"""Hardened production settings."""

import os

from .base import *  # noqa: F403

if not os.environ.get("SECRET_KEY") or SECRET_KEY == "unsafe-development-key-change-before-deploy":
	raise RuntimeError("Set a unique SECRET_KEY before running production settings.")
if not ALLOWED_HOSTS:
	raise RuntimeError("Set ALLOWED_HOSTS before running production settings.")
if LEARNING_MALWARE_SCANNER == "disabled":
	# Allow deployments without a ClamAV sidecar to start. Uploads still undergo
	# format, signature, size, and content validation; malware scanning is
	# recorded as not configured until LEARNING_MALWARE_SCANNER is set.
	import warnings
	warnings.warn("Malware scanning is disabled for uploads in production.", RuntimeWarning)

DEBUG = False
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
JWT_COOKIE_SECURE = True
JWT_COOKIE_SAMESITE = "None"
SECURE_SSL_REDIRECT = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
CSRF_COOKIE_SAMESITE = "None"
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_HSTS_SECONDS = int(os.environ.get("SECURE_HSTS_SECONDS", "31536000"))
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
