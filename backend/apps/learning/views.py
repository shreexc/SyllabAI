import secrets
import string
from uuid import UUID

from django.db import transaction
from django.utils import timezone
from django.http import FileResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.csrf import enforce_csrf
from apps.accounts.permissions import IsStudent, IsTeacher
from apps.accounts.serializers import EmptySerializer
from apps.common.utils import success_response
from .models import AssistantConversation, AssistantMessage, Classroom, LearningResource, PreparationRequest
from .permissions import IsLearningUser
from .selectors import get_owned_preparation, get_owned_resource
from .serializers import (
    AssistantMessageCreateSerializer,
    ClassroomCreateSerializer,
    ClassroomJoinSerializer,
    ClassroomSerializer,
    LearningResourceSerializer,
    PreparationCreateSerializer,
    PreparationRequestSerializer,
    UploadSerializer,
)
from .services.assistant import generate_reply, retrieve_relevant_chunks
from .services.preparation import create_preparation
from .services.search import search_resources
from .tasks import enqueue_preparation, enqueue_resource


def generate_class_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        if not Classroom.objects.filter(class_code=code).exists():
            return code


class LearningView(APIView):
    permission_classes = [IsAuthenticated, IsLearningUser]
    required_role = None

    def get_permissions(self):
        permissions = [permission() for permission in self.permission_classes]
        if self.required_role == "teacher":
            permissions.append(IsTeacher())
        elif self.required_role == "student":
            permissions.append(IsStudent())
        return permissions


class TeacherClassroomCollectionView(LearningView):
    required_role = "teacher"

    def get(self, request):
        classrooms = Classroom.objects.filter(teacher=request.user).prefetch_related("students")
        return success_response("Classrooms loaded.", {"results": ClassroomSerializer(classrooms, many=True, context={"request": request}).data})

    def post(self, request):
        enforce_csrf(request)
        serializer = ClassroomCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        classroom = Classroom.objects.create(
            teacher=request.user,
            name=serializer.validated_data["name"],
            subject=serializer.validated_data["subject"],
            class_code=generate_class_code(),
        )
        return success_response("Class created.", {"classroom": ClassroomSerializer(classroom, context={"request": request}).data}, status.HTTP_201_CREATED)


class StudentClassroomCollectionView(LearningView):
    required_role = "student"

    def get(self, request):
        classrooms = Classroom.objects.filter(students=request.user).select_related("teacher")
        return success_response("Classrooms loaded.", {"results": ClassroomSerializer(classrooms, many=True, context={"request": request}).data})

    def post(self, request):
        enforce_csrf(request)
        serializer = ClassroomJoinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        code = serializer.validated_data["class_code"].upper()
        classroom = Classroom.objects.select_related("teacher").filter(class_code=code).first()
        if classroom is None:
            raise NotFound("No class was found with that class code.")
        classroom.students.add(request.user)
        return success_response("Class joined.", {"classroom": ClassroomSerializer(classroom, context={"request": request}).data})


class AssistantChatView(LearningView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    def post(self, request):
        enforce_csrf(request)
        serializer = AssistantMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resource = get_owned_resource(request.user, serializer.validated_data["resource_id"])
        if resource.status != LearningResource.Status.READY:
            raise ValidationError({"resource_id": ["Resource processing must complete before asking questions."]})

        conversation_id = serializer.validated_data.get("conversation_id")
        conversation = None
        if conversation_id:
            conversation = AssistantConversation.objects.filter(
                id=conversation_id,
                user=request.user,
                resource=resource,
            ).first()
            if conversation is None:
                raise NotFound("Conversation not found.")

        question = serializer.validated_data["message"]
        chunks = retrieve_relevant_chunks(resource, question)
        reply = generate_reply(question, chunks)
        sources = [
            {
                "chunk_id": str(chunk.id),
                "page_number": chunk.page_number,
                "snippet": chunk.text[:220],
            }
            for chunk in chunks
        ]
        if conversation is None:
            conversation = AssistantConversation.objects.create(
                user=request.user,
                resource=resource,
                title=question[:117] + ("..." if len(question) > 120 else ""),
            )
        AssistantMessage.objects.bulk_create([
            AssistantMessage(conversation=conversation, role=AssistantMessage.Role.USER, content=question),
            AssistantMessage(conversation=conversation, role=AssistantMessage.Role.ASSISTANT, content=reply, sources=sources),
        ])
        conversation.save(update_fields=["updated_at"])
        return success_response("Assistant response generated.", {
            "conversation_id": str(conversation.id),
            "reply": reply,
            "sources": sources,
        })


class TeacherAssistantChatView(AssistantChatView):
    required_role = "teacher"


class StudentAssistantChatView(AssistantChatView):
    required_role = "student"


class AssistantHistoryView(LearningView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    def get(self, request, conversation_id=None):
        conversations = AssistantConversation.objects.filter(user=request.user).select_related("resource")
        if conversation_id:
            conversation = conversations.filter(id=conversation_id).first()
            if conversation is None:
                raise NotFound("Conversation not found.")
            messages = conversation.messages.all()
            return success_response("Conversation loaded.", {
                "id": str(conversation.id),
                "resource": {"id": str(conversation.resource_id), "title": conversation.resource.title},
                "title": conversation.title,
                "messages": [{
                    "role": message.role,
                    "content": message.content,
                    "sources": message.sources,
                    "created_at": message.created_at,
                } for message in messages],
            })
        results = [{
            "id": str(conversation.id),
            "resource_id": str(conversation.resource_id),
            "resource_title": conversation.resource.title,
            "title": conversation.title,
            "created_at": conversation.created_at,
            "updated_at": conversation.updated_at,
        } for conversation in conversations[:100]]
        return success_response("Conversation history loaded.", {"results": results, "count": len(results)})

    def delete(self, request, conversation_id):
        enforce_csrf(request)
        conversation = AssistantConversation.objects.filter(
            id=conversation_id,
            user=request.user,
        ).first()
        if conversation is None:
            raise NotFound("Conversation not found.")
        conversation.delete()
        return success_response("Conversation deleted.", {"conversation_id": str(conversation_id)})


class TeacherAssistantHistoryView(AssistantHistoryView):
    required_role = "teacher"


class StudentAssistantHistoryView(AssistantHistoryView):
    required_role = "student"


class SearchView(LearningView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    @extend_schema(
        summary="Search owned learning resources",
        description="Returns ready resources owned by the authenticated user. Search selects a source only; it does not generate educational content.",
        responses={200: LearningResourceSerializer(many=True)},
    )
    def get(self, request):
        query = request.query_params.get("q", "")
        preparation_type = request.query_params.get("type", "")
        resources = search_resources(request.user, query, preparation_type)
        return success_response("Resources found.", {"results": LearningResourceSerializer(resources, many=True).data, "query": query, "preparation_type": preparation_type})


class UploadView(LearningView):
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    @extend_schema(
        summary="Upload private learning resource",
        description="Validates and stores an allowed file privately, then queues extraction/chunking. Ownership is assigned from the authenticated user, never from request data.",
        request=UploadSerializer,
        responses={202: OpenApiResponse(description="Resource accepted; its extraction job is processing asynchronously.")},
    )
    def post(self, request):
        enforce_csrf(request)
        serializer = UploadSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        resource = serializer.save()
        transaction.on_commit(lambda: enqueue_resource(str(resource.id)))
        return success_response("Upload accepted; processing started.", {"resource": LearningResourceSerializer(resource).data}, status.HTTP_202_ACCEPTED)


class ResourceDetailView(LearningView):
    @extend_schema(summary="Get owned resource status and preview", responses={200: LearningResourceSerializer})
    def get(self, request, resource_id: UUID):
        resource = get_owned_resource(request.user, resource_id)
        return success_response("Resource loaded.", {"resource": LearningResourceSerializer(resource).data})


class ResourceFileView(LearningView):
    @extend_schema(
        summary="Stream an owned resource file privately",
        responses={200: OpenApiResponse(response=OpenApiTypes.BINARY, description="Private resource bytes; the user must own the resource."), 404: OpenApiResponse(description="Resource not found or has no file.")},
    )
    def get(self, request, resource_id: UUID):
        resource = get_owned_resource(request.user, resource_id)
        if not resource.file:
            raise NotFound("The resource has no stored file.")
        response = FileResponse(resource.file.open("rb"), content_type=resource.mime_type or "application/octet-stream")
        response["Content-Disposition"] = f'inline; filename="{resource.file.name.rsplit("/", 1)[-1]}"'
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response


class PreparationCollectionView(LearningView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    @extend_schema(
        summary="List the authenticated user's preparation history",
        description="Returns only preparation requests owned by the current user. Optional preparation_type and status filters may be used; at most 100 newest items are returned.",
        responses={200: PreparationRequestSerializer(many=True)},
    )
    def get(self, request):
        queryset = PreparationRequest.objects.filter(user=request.user).select_related("resource")
        preparation_type = request.query_params.get("type")
        if preparation_type:
            if preparation_type not in PreparationRequest.PreparationType.values:
                raise ValidationError({"type": ["Choose a supported preparation type."]})
            queryset = queryset.filter(preparation_type=preparation_type)
        state = request.query_params.get("status")
        if state:
            if state not in PreparationRequest.Status.values:
                raise ValidationError({"status": ["Choose a supported preparation status."]})
            queryset = queryset.filter(status=state)
        items = list(queryset.order_by("-created_at")[:100])
        return success_response("Preparation history loaded.", {"results": PreparationRequestSerializer(items, many=True, context={"request": request}).data, "count": len(items)})

    @extend_schema(
        summary="Create a preparation job",
        description="Validates resource ownership, type-specific bounded options, then persists and queues an asynchronous preparation. Completed exact-version results may be served from cache.",
        request=PreparationCreateSerializer,
        responses={202: PreparationRequestSerializer},
    )
    def post(self, request):
        enforce_csrf(request)
        serializer = PreparationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        preparation, queue_job = create_preparation(user=request.user, **serializer.validated_data)
        if queue_job:
            transaction.on_commit(lambda: enqueue_preparation(str(preparation.id)))
        response_status = status.HTTP_202_ACCEPTED if queue_job else status.HTTP_200_OK
        return success_response("Preparation queued." if queue_job else "Matching preparation result reused.", {"preparation": PreparationRequestSerializer(preparation).data}, response_status)


class PreparationDetailView(LearningView):
    @extend_schema(summary="Get owned preparation status and result", responses={200: PreparationRequestSerializer})
    def get(self, request, preparation_id: UUID):
        preparation = get_owned_preparation(request.user, preparation_id)
        return success_response("Preparation status loaded.", {"preparation": PreparationRequestSerializer(preparation).data})

    @extend_schema(summary="Delete an owned preparation", responses={200: OpenApiResponse(description="Preparation deleted.")})
    def delete(self, request, preparation_id: UUID):
        enforce_csrf(request)
        preparation = get_owned_preparation(request.user, preparation_id)
        preparation_id_text = str(preparation.id)
        preparation.delete()
        return success_response("Preparation deleted.", {"preparation_id": preparation_id_text})


class PreparationCancelView(LearningView):
    @extend_schema(
        summary="Cancel an owned pending or processing preparation",
        description="Atomically transitions only the authenticated user's pending/processing request to cancelled.",
        request=EmptySerializer,
        responses={200: PreparationRequestSerializer, 404: OpenApiResponse(description="Preparation request not found.")},
    )
    def post(self, request, preparation_id: UUID):
        enforce_csrf(request)
        preparation = get_owned_preparation(request.user, preparation_id)
        if preparation.status in {PreparationRequest.Status.PENDING, PreparationRequest.Status.PROCESSING}:
            updated = PreparationRequest.objects.filter(
                id=preparation.id,
                user=request.user,
                status__in=[PreparationRequest.Status.PENDING, PreparationRequest.Status.PROCESSING],
            ).update(status=PreparationRequest.Status.CANCELLED, completed_at=timezone.now())
            if updated:
                preparation.status = PreparationRequest.Status.CANCELLED
                preparation.completed_at = timezone.now()
        return success_response("Preparation cancelled." if preparation.status == PreparationRequest.Status.CANCELLED else "Preparation is already finished.", {"preparation": PreparationRequestSerializer(preparation).data})


class PreparationResultFileView(LearningView):
    @extend_schema(
        summary="Stream a private owned preparation image",
        responses={200: OpenApiResponse(response=OpenApiTypes.BINARY, description="Private generated/extracted image or SVG storyboard bytes."), 404: OpenApiResponse(description="Preparation result file not found.")},
    )
    def get(self, request, preparation_id: UUID):
        preparation = get_owned_preparation(request.user, preparation_id)
        if not preparation.result_file:
            raise NotFound("This preparation has no image file.")
        response = FileResponse(preparation.result_file.open("rb"), content_type=preparation.result.get("mime_type", "application/octet-stream"))
        response["Content-Disposition"] = f'inline; filename="{preparation.result_file.name.rsplit("/", 1)[-1]}"'
        response["X-Content-Type-Options"] = "nosniff"
        response["Cache-Control"] = "private, no-store"
        return response


class TeacherSearchView(SearchView):
    required_role = "teacher"


class StudentSearchView(SearchView):
    required_role = "student"


class TeacherUploadView(UploadView):
    required_role = "teacher"


class StudentUploadView(UploadView):
    required_role = "student"


class TeacherResourceDetailView(ResourceDetailView):
    required_role = "teacher"


class StudentResourceDetailView(ResourceDetailView):
    required_role = "student"


class TeacherResourceFileView(ResourceFileView):
    required_role = "teacher"


class StudentResourceFileView(ResourceFileView):
    required_role = "student"


class TeacherPreparationCollectionView(PreparationCollectionView):
    required_role = "teacher"


class StudentPreparationCollectionView(PreparationCollectionView):
    required_role = "student"


class TeacherPreparationDetailView(PreparationDetailView):
    required_role = "teacher"


class StudentPreparationDetailView(PreparationDetailView):
    required_role = "student"


class TeacherPreparationCancelView(PreparationCancelView):
    required_role = "teacher"


class StudentPreparationCancelView(PreparationCancelView):
    required_role = "student"


class ResourceCollectionView(LearningView):
    @extend_schema(summary="List owned learning resources", responses={200: LearningResourceSerializer(many=True)})
    def get(self, request):
        resources = LearningResource.objects.filter(owner=request.user).order_by("-created_at")
        return success_response("Resources loaded.", {"results": LearningResourceSerializer(resources, many=True, context={"request": request}).data, "count": resources.count()})


class TeacherResourceCollectionView(ResourceCollectionView):
    required_role = "teacher"


class StudentResourceCollectionView(ResourceCollectionView):
    required_role = "student"


class QuizAttemptView(LearningView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    def post(self, request, preparation_id: UUID):
        enforce_csrf(request)
        preparation = get_owned_preparation(request.user, preparation_id)
        if preparation.preparation_type != PreparationRequest.PreparationType.QUIZ:
            raise ValidationError({"detail": "This preparation is not a quiz."})
        user_answers = request.data.get("answers", {})
        questions = preparation.result.get("questions", [])
        total = len(questions)
        score = 0
        review = []
        for q in questions:
            qid = str(q.get("id"))
            expected = str(q.get("answer", "")).strip().casefold()
            submitted = str(user_answers.get(qid, "")).strip().casefold()
            is_correct = bool(submitted and submitted == expected)
            if is_correct:
                score += 1
            review.append({
                "id": q.get("id"),
                "question": q.get("question"),
                "type": q.get("type"),
                "user_answer": user_answers.get(qid, ""),
                "correct_answer": q.get("answer"),
                "is_correct": is_correct,
                "explanation": q.get("explanation", ""),
            })
        percentage = round((score / total) * 100) if total > 0 else 0
        
        attempts = preparation.options.get("attempts", [])
        attempts.append({
            "score": score,
            "total": total,
            "percentage": percentage,
            "created_at": timezone.now().isoformat(),
        })
        preparation.options["attempts"] = attempts
        preparation.save(update_fields=["options"])

        return success_response("Quiz evaluated.", {
            "score": score,
            "total": total,
            "percentage": percentage,
            "review": review,
        })


class TeacherQuizAttemptView(QuizAttemptView):
    required_role = "teacher"


class StudentQuizAttemptView(QuizAttemptView):
    required_role = "student"


class FlashcardReviewView(LearningView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "user"

    def post(self, request, preparation_id: UUID):
        enforce_csrf(request)
        preparation = get_owned_preparation(request.user, preparation_id)
        if preparation.preparation_type != PreparationRequest.PreparationType.FLASHCARD:
            raise ValidationError({"detail": "This preparation is not a flashcard deck."})
        card_id = str(request.data.get("card_id", ""))
        rating = str(request.data.get("rating", "")).strip().lower()
        if rating not in {"again", "hard", "good", "easy"}:
            raise ValidationError({"rating": ["Choose one of: again, hard, good, easy."]})
        
        reviews = preparation.options.get("reviews", {})
        reviews[card_id] = rating
        preparation.options["reviews"] = reviews
        preparation.save(update_fields=["options"])

        cards = preparation.result.get("cards", [])
        total = len(cards)
        reviewed = len(reviews)
        known = sum(1 for r in reviews.values() if r in {"good", "easy"})
        need_review = sum(1 for r in reviews.values() if r in {"again", "hard"})

        return success_response("Flashcard review recorded.", {
            "total": total,
            "reviewed": reviewed,
            "known": known,
            "need_review": need_review,
            "reviews": reviews,
        })


class TeacherFlashcardReviewView(FlashcardReviewView):
    required_role = "teacher"


class StudentFlashcardReviewView(FlashcardReviewView):
    required_role = "student"


class TeacherPreparationResultFileView(PreparationResultFileView):
    required_role = "teacher"


class StudentPreparationResultFileView(PreparationResultFileView):
    required_role = "student"

