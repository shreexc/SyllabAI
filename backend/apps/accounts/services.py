import hashlib
import hmac
import json
import logging
import secrets
import smtplib
from datetime import timedelta
from email.utils import parseaddr
from urllib import error as urlerror
from urllib import request as urlrequest

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model
from django.core.mail import EmailMultiAlternatives
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import APIException, AuthenticationFailed, PermissionDenied, ValidationError
from rest_framework_simplejwt.tokens import RefreshToken

from .models import AccountEmailOTP

User = get_user_model()
logger = logging.getLogger(__name__)


class EmailDeliveryError(APIException):
    status_code = 503
    default_detail = "Email delivery is unavailable. Check the backend email configuration and try again."
    default_code = "email_delivery_unavailable"


def _send_brevo_http(*, subject: str, text_message: str, html_message: str, to_email: str) -> int:
    sender_name, sender_email = parseaddr(settings.DEFAULT_FROM_EMAIL)
    payload = json.dumps({
        "sender": {"email": sender_email or settings.DEFAULT_FROM_EMAIL, "name": sender_name or "SyllabAI"},
        "to": [{"email": to_email}],
        "subject": subject,
        "textContent": text_message,
        "htmlContent": html_message,
    }).encode("utf-8")
    request = urlrequest.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=payload,
        method="POST",
        headers={
            "accept": "application/json",
            "content-type": "application/json",
            "api-key": settings.BREVO_API_KEY,
        },
    )
    with urlrequest.urlopen(request, timeout=settings.EMAIL_TIMEOUT) as response:
        return 1 if 200 <= response.status < 300 else 0


def _send_email_message(*, subject: str, text_message: str, html_message: str, to_email: str) -> int:
    if settings.BREVO_API_KEY:
        return _send_brevo_http(
            subject=subject,
            text_message=text_message,
            html_message=html_message,
            to_email=to_email,
        )
    message = EmailMultiAlternatives(
        subject=subject,
        body=text_message,
        from_email=settings.DEFAULT_FROM_EMAIL,
        to=[to_email],
    )
    message.attach_alternative(html_message, "text/html")
    return message.send(fail_silently=False)


def register_user(*, email: str, password: str, first_name: str, last_name: str, role: str):
    normalized_email = User.objects.normalize_email(email).strip().lower()
    try:
        validate_email(normalized_email)
    except DjangoValidationError as error:
        raise ValidationError({"email": list(error.messages)}) from error
    if User.objects.filter(email__iexact=normalized_email).exists():
        raise ValidationError({"email": ["A user with this email already exists."]})
    user = User(
        email=normalized_email,
        first_name=first_name.strip(),
        last_name=last_name.strip(),
        role=role,
        is_active=False,
    )
    try:
        user.full_clean(exclude=("password", "last_login"))
        user.set_password(password)
        with transaction.atomic():
            user.save()
    except DjangoValidationError as error:
        raise ValidationError(error.message_dict) from error
    except IntegrityError as error:
        raise ValidationError({"email": ["A user with this email already exists."]}) from error
    return user


def _otp_digest(user, purpose: str, code: str) -> str:
    message = f"{user.pk}:{purpose}:{code}".encode("utf-8")
    return hmac.new(str(settings.SECRET_KEY).encode("utf-8"), message, hashlib.sha256).hexdigest()


def send_account_otp(user, purpose: str) -> None:
    if settings.BREVO_API_KEY:
        if not settings.DEFAULT_FROM_EMAIL:
            raise EmailDeliveryError()
    elif not settings.EMAIL_HOST_USER or not settings.EMAIL_HOST_PASSWORD or not settings.DEFAULT_FROM_EMAIL:
        raise EmailDeliveryError()

    code = f"{secrets.randbelow(1_000_000):06d}"
    now = timezone.now()
    lifetime_minutes = int(getattr(settings, "ACCOUNT_OTP_TTL_MINUTES", 10))
    AccountEmailOTP.objects.filter(user=user, purpose=purpose).delete()
    otp = AccountEmailOTP.objects.create(
        user=user,
        purpose=purpose,
        code_digest=_otp_digest(user, purpose, code),
        expires_at=now + timedelta(minutes=lifetime_minutes),
    )

    purpose_label = "email verification" if purpose == AccountEmailOTP.Purpose.EMAIL_VERIFICATION else "password reset"
    expires_text = f"{lifetime_minutes} minute" if lifetime_minutes == 1 else f"{lifetime_minutes} minutes"
    subject = f"Your SyllabAI {purpose_label} code"
    text_message = f"Your SyllabAI {purpose_label} code is {code}. It expires in {expires_text}."
    html_message = f"""\
<!doctype html>
<html>
  <body style="margin:0;padding:24px;font-family:Arial,sans-serif;color:#202124;">
    <p>Your SyllabAI {purpose_label} code is:</p>
    <p style="font-size:36px;font-weight:700;letter-spacing:8px;line-height:1.2;margin:20px 0;">{code}</p>
    <p>This code expires in {expires_text}.</p>
  </body>
</html>
"""
    try:
        sent = _send_email_message(
            subject=subject,
            text_message=text_message,
            html_message=html_message,
            to_email=user.email,
        )
    except (OSError, smtplib.SMTPException, urlerror.HTTPError, urlerror.URLError) as error:
        otp.consumed_at = timezone.now()
        otp.save(update_fields=("consumed_at",))
        logger.exception("Email delivery failed for account OTP")
        raise EmailDeliveryError() from error

    if sent != 1:
        otp.consumed_at = timezone.now()
        otp.save(update_fields=("consumed_at",))
        raise EmailDeliveryError()


def verify_account_otp(user, purpose: str, code: str) -> None:
    now = timezone.now()
    valid = False
    with transaction.atomic():
        otp = AccountEmailOTP.objects.select_for_update().filter(
            user=user,
            purpose=purpose,
            consumed_at__isnull=True,
        ).order_by("-created_at").first()

        if otp is not None:
            if otp.expires_at <= now or otp.failed_attempts >= 5:
                otp.consumed_at = now
                otp.save(update_fields=("consumed_at",))
            elif hmac.compare_digest(otp.code_digest, _otp_digest(user, purpose, code)):
                otp.consumed_at = now
                otp.save(update_fields=("consumed_at",))
                valid = True
            else:
                otp.failed_attempts += 1
                if otp.failed_attempts >= 5:
                    otp.consumed_at = now
                otp.save(update_fields=("failed_attempts", "consumed_at"))

    if not valid:
        raise ValidationError({"code": ["The code is invalid or expired."]})


def authenticate_user(*, email: str, password: str, expected_role: str):
    normalized_email = User.objects.normalize_email(email).strip().lower()
    existing_user = User.objects.filter(email__iexact=normalized_email).first()
    if existing_user is not None and not existing_user.is_active:
        raise AuthenticationFailed("This account is inactive.")
    user = authenticate(username=normalized_email, password=password)
    if user is None:
        raise AuthenticationFailed("Invalid email or password.")
    if not user.is_active:
        raise AuthenticationFailed("This account is inactive.")
    if user.role != expected_role:
        other_role = "student" if expected_role == "teacher" else "teacher"
        raise PermissionDenied(f"This account is registered as a {other_role}.")
    return user


def create_token_pair(user) -> tuple[str, str]:
    refresh = RefreshToken.for_user(user)
    return str(refresh.access_token), str(refresh)
