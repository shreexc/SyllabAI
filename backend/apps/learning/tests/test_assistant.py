import json
from types import SimpleNamespace
from unittest.mock import Mock, patch

from django.test import SimpleTestCase, override_settings
from rest_framework.exceptions import ValidationError

from apps.learning.generators.animation import AnimationGenerator
from apps.learning.generators.quiz import QuizGenerator
from apps.learning.services.assistant import (
    AssistantConfigurationError,
    AssistantProviderError,
    _cosine_similarity,
    embed_texts,
    generate_reply,
)
from apps.learning.services.validation import validate_preparation_output


class FakeChunks:
    def __init__(self, chunks):
        self.chunks = chunks

    def filter(self, **_filters):
        return self

    def values_list(self, *_args, **_kwargs):
        return self.chunks


def fake_resource(text):
    return SimpleNamespace(
        title="Biology",
        resource_version=1,
        chunks=FakeChunks([text]),
    )


class AssistantEmbeddingTests(SimpleTestCase):
    @override_settings(
        ASSISTANT_EMBEDDING_API_BASE_URL="https://embeddings.example/v1",
        ASSISTANT_EMBEDDING_API_KEY="test-key",
        ASSISTANT_EMBEDDING_MODEL="test-embedding-model",
        ASSISTANT_LLM_TIMEOUT_SECONDS=5,
    )
    @patch("apps.learning.services.assistant.urlopen")
    def test_embedding_batch_sorts_provider_results_by_index(self, urlopen):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.read.return_value = json.dumps({
            "data": [
                {"index": 1, "embedding": [0, 1]},
                {"index": 0, "embedding": [1, 0]},
            ],
        }).encode()
        urlopen.return_value = response

        vectors = embed_texts(["first text", "second text"])

        self.assertEqual(vectors, [[1.0, 0.0], [0.0, 1.0]])
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "https://embeddings.example/v1/embeddings")
        self.assertEqual(json.loads(request.data)["input"], ["first text", "second text"])

    @override_settings(
        ASSISTANT_EMBEDDING_API_BASE_URL="https://embeddings.example/v1",
        ASSISTANT_EMBEDDING_API_KEY="test-key",
        ASSISTANT_EMBEDDING_MODEL="test-embedding-model",
        ASSISTANT_LLM_TIMEOUT_SECONDS=5,
    )
    @patch("apps.learning.services.assistant.urlopen")
    def test_invalid_embedding_dimensions_are_rejected(self, urlopen):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.read.return_value = json.dumps({
            "data": [
                {"index": 0, "embedding": [1, 0]},
                {"index": 1, "embedding": [0]},
            ],
        }).encode()
        urlopen.return_value = response

        with self.assertRaises(AssistantProviderError):
            embed_texts(["first text", "second text"])

    @override_settings(
        ASSISTANT_EMBEDDING_API_BASE_URL="",
        ASSISTANT_EMBEDDING_API_KEY="",
        ASSISTANT_EMBEDDING_MODEL="",
    )
    def test_embedding_provider_configuration_is_required(self):
        with self.assertRaises(AssistantConfigurationError):
            embed_texts(["some text"])

    @override_settings(
        ASSISTANT_EMBEDDING_API_BASE_URL="https://embeddings.example/v1",
        ASSISTANT_EMBEDDING_API_KEY="test-key",
        ASSISTANT_EMBEDDING_MODEL="test-embedding-model",
        ASSISTANT_LLM_TIMEOUT_SECONDS=5,
    )
    @patch("apps.learning.services.assistant.urlopen")
    def test_embedding_batch_accepts_results_without_index(self, urlopen):
        response = Mock()
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        response.read.return_value = json.dumps({
            "data": [
                {"embedding": [1, 0]},
                {"embedding": [0, 1]},
            ],
        }).encode()
        urlopen.return_value = response

        vectors = embed_texts(["first text", "second text"])

        self.assertEqual(vectors, [[1.0, 0.0], [0.0, 1.0]])

    def test_cosine_similarity_ranks_aligned_vectors(self):
        self.assertAlmostEqual(_cosine_similarity([1.0, 0.0], [0.8, 0.6]), 0.8)
        self.assertEqual(_cosine_similarity([1.0], [0.0, 1.0]), -1.0)

    @patch("apps.learning.services.assistant.generate_text", side_effect=AssistantProviderError())
    def test_chat_returns_source_fallback_when_provider_fails(self, _generate_text):
        chunks = [SimpleNamespace(page_number=3, text="The heart pumps blood through the body.")]

        reply = generate_reply("What does the heart do?", chunks)

        self.assertIn("[Page 3]", reply)
        self.assertIn("The heart pumps blood", reply)

    @override_settings(ASSISTANT_LLM_API_KEY="test-key", ASSISTANT_LLM_MODEL="test-model")
    @patch("apps.learning.generators.quiz.generate_json")
    def test_llm_quiz_is_translated_and_source_validated(self, generate_json):
        source = "The heart pumps blood through the circulatory system."
        generate_json.return_value = {
            "title": "Circulation Check",
            "questions": [{
                "question": "Which organ pumps blood?",
                "options": ["heart", "lung", "brain", "kidney"],
                "correctAnswerIndex": 0,
                "explanation": source,
                "sourceSection": "Circulation",
            }],
        }

        result = QuizGenerator().generate(fake_resource(source), {
            "count": 1,
            "difficulty": "easy",
            "question_types": ["mcq"],
        })
        validate_preparation_output("quiz", result, fake_resource(source))

        self.assertEqual(result["questions"][0]["answer"], "heart")
        self.assertEqual(result["questions"][0]["choices"], ["heart", "lung", "brain", "kidney"])

    @override_settings(ASSISTANT_LLM_API_KEY="test-key", ASSISTANT_LLM_MODEL="test-model")
    @patch("apps.learning.generators.quiz.generate_json")
    def test_quiz_generator_rejects_multiple_selected_formats(self, generate_json):
        source = "The human heart pumps blood through the circulatory system."

        with self.assertRaises(ValidationError):
            QuizGenerator().generate(
                fake_resource(source),
                {"count": 1, "difficulty": "medium", "question_types": ["mcq", "true_false"]},
            )

        generate_json.assert_not_called()

    def test_selected_quiz_formats_create_matching_question_types(self):
        source = "The human heart pumps blood through the circulatory system."

        mcq = QuizGenerator().generate(
            fake_resource(source),
            {"count": 1, "difficulty": "medium", "question_types": ["mcq"]},
        )
        fill_in_blank = QuizGenerator().generate(
            fake_resource(source),
            {"count": 1, "difficulty": "medium", "question_types": ["fill_in_blank"]},
        )
        true_false = QuizGenerator().generate(
            fake_resource(source),
            {"count": 1, "difficulty": "medium", "question_types": ["true_false"]},
        )

        self.assertEqual(mcq["questions"][0]["type"], "mcq")
        self.assertEqual(len(mcq["questions"][0]["choices"]), 4)
        self.assertIn(mcq["questions"][0]["answer"], mcq["questions"][0]["choices"])
        self.assertEqual(fill_in_blank["questions"][0]["type"], "fill_in_blank")
        self.assertEqual(true_false["questions"][0]["type"], "true_false")

    def test_mcq_does_not_change_format_when_source_has_no_distractors(self):
        source = "aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa."

        with self.assertRaises(ValidationError):
            QuizGenerator().generate(
                fake_resource(source),
                {"count": 1, "difficulty": "medium", "question_types": ["mcq"]},
            )

    def test_prebuilt_animation_matches_pdf_title_without_llm_generation(self):
        optics = SimpleNamespace(title="Optics.pdf", resource_version=1, chunks=FakeChunks([]))
        organic = SimpleNamespace(title="Organic Chemistry", resource_version=1, chunks=FakeChunks([]))

        optics_result = AnimationGenerator().generate(optics, {"duration": 90})
        organic_result = AnimationGenerator().generate(organic, {"duration": 90})

        self.assertEqual(optics_result["local_animation"], "optics")
        self.assertEqual(optics_result["local_html_url"], "/animations/optics.html")
        self.assertEqual(organic_result["local_animation"], "organic_chemistry")
        self.assertEqual(organic_result["local_html_url"], "/animations/organic_chemistry.html")

    @override_settings(ASSISTANT_LLM_API_KEY="test-key", ASSISTANT_LLM_MODEL="test-model")
    @patch("apps.learning.generators.animation.generate_json")
    def test_llm_storyboard_maps_to_existing_player_schema(self, generate_json):
        sentences = [
            "The heart pumps blood through the body.",
            "The left ventricle sends oxygenated blood to the body.",
            "Heart valves keep blood moving in one direction.",
        ]
        generate_json.return_value = {
            "title": "The Heart",
            "learningObjectives": ["Describe circulation"],
            "scenes": [
                {
                    "id": f"scene-{index + 1}",
                    "type": scene_type,
                    "title": scene_type,
                    "narration": narration,
                    "caption": narration,
                    "durationSeconds": 10,
                    "visualElements": [],
                    "sourceSections": ["Circulation"],
                }
                for index, (scene_type, narration) in enumerate(zip(
                    ["title", "process", "summary"], sentences, strict=True
                ))
            ],
        }

        result = AnimationGenerator().generate(
            fake_resource(" ".join(sentences)),
            {"duration": 30, "difficulty": "beginner"},
        )
        validate_preparation_output("animation", result, fake_resource(" ".join(sentences)))

        self.assertEqual(result["duration"], 30)
        self.assertEqual(result["scenes"][0]["visual"], "title_card")
        self.assertEqual(result["scenes"][-1]["type"], "summary")
        first_user_prompt = generate_json.call_args_list[0].args[0][1]["content"]
        self.assertIn("Create an extraordinary, professionally directed", first_user_prompt)
        self.assertIn("Topic: Biology", first_user_prompt)
        self.assertIn("The heart pumps blood through the body.", first_user_prompt)
        self.assertIn("Target duration: Determine intelligently from the educational content.", first_user_prompt)
        self.assertIn("Begin production.", first_user_prompt)