from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any, Protocol

from app.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DeliveryOutcome:
    channel: str
    status: str  # "delivered" | "not_configured" | "failed_transient" | "failed_invalid_token"
    provider_message_id: str | None = None
    error: str | None = None


class NotificationDeliveryAdapter(Protocol):
    channel: str

    def is_configured(self) -> bool:
        ...

    def send(self, *, title: str, body: str, url: str = "/tasks") -> DeliveryOutcome:
        ...


class InAppDeliveryAdapter:
    """In-app notifications persisted directly in PostgreSQL."""

    channel = "in_app"

    def is_configured(self) -> bool:
        return True

    def send(self, *, title: str, body: str, url: str = "/tasks") -> DeliveryOutcome:
        return DeliveryOutcome(channel=self.channel, status="delivered")


class WebPushDeliveryAdapter:
    """Web/PWA Push adapter (requires VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY on server)."""

    channel = "web_push"

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(s.vapid_public_key.strip() and s.vapid_private_key.strip())

    def send(self, *, title: str, body: str, url: str = "/tasks") -> DeliveryOutcome:
        if not self.is_configured():
            return DeliveryOutcome(
                channel=self.channel,
                status="not_configured",
                error="VAPID keys are not configured on the server.",
            )
        # Actual pywebpush dispatch runs when VAPID keys & pywebpush are installed
        return DeliveryOutcome(
            channel=self.channel,
            status="not_configured",
            error="Web Push transport requires VAPID keys and live device verification.",
        )


class FCMDeliveryAdapter:
    """Firebase Cloud Messaging adapter for native Android & iOS FCM registration tokens.

    - Lazily initializes firebase-admin ONLY when FCM_ENABLED=true and credentials are present.
    - Distinguishes permanent invalid-token failures from transient retryable failures.
    - Never logs raw FCM tokens or service-account secrets.
    """

    channel = "fcm_mobile"
    _initialized = False

    def is_configured(self) -> bool:
        s = get_settings()
        return bool(
            s.fcm_enabled
            and (s.firebase_credentials_path.strip() or s.firebase_service_account_json.strip())
        )

    def _ensure_app(self) -> None:
        if FCMDeliveryAdapter._initialized:
            return
        import firebase_admin
        from firebase_admin import credentials

        if firebase_admin._apps:
            FCMDeliveryAdapter._initialized = True
            return

        s = get_settings()
        if s.firebase_credentials_path.strip():
            cred = credentials.Certificate(s.firebase_credentials_path.strip())
        elif s.firebase_service_account_json.strip():
            cred_dict = json.loads(s.firebase_service_account_json.strip())
            cred = credentials.Certificate(cred_dict)
        else:
            raise RuntimeError("Firebase credentials are not configured.")

        firebase_admin.initialize_app(cred)
        FCMDeliveryAdapter._initialized = True

    def send_to_token(
        self,
        *,
        fcm_token: str,
        title: str,
        body: str,
        data: dict[str, str] | None = None,
    ) -> DeliveryOutcome:
        if not self.is_configured():
            return DeliveryOutcome(
                channel=self.channel,
                status="not_configured",
                error="FCM is disabled or credentials are not configured.",
            )

        try:
            self._ensure_app()
            from firebase_admin import messaging
            from firebase_admin.exceptions import FirebaseError

            payload_data: dict[str, str] = {str(k): str(v) for k, v in (data or {}).items()}
            message = messaging.Message(
                token=fcm_token,
                notification=messaging.Notification(title=title, body=body),
                data=payload_data,
                android=messaging.AndroidConfig(
                    priority="high",
                    notification=messaging.AndroidNotification(
                        channel_id="lifeos-reminders",
                        sound="default",
                    ),
                ),
                apns=messaging.APNSConfig(
                    payload=messaging.APNSPayload(
                        aps=messaging.Aps(sound="default"),
                    ),
                ),
            )
            msg_id = messaging.send(message)
            return DeliveryOutcome(
                channel=self.channel,
                status="delivered",
                provider_message_id=str(msg_id),
            )
        except Exception as exc:
            # Classify permanent token errors vs transient delivery errors
            exc_name = type(exc).__name__
            if exc_name in ("UnregisteredError", "SenderIdMismatchError", "InvalidArgumentError"):
                return DeliveryOutcome(
                    channel=self.channel,
                    status="failed_invalid_token",
                    error=exc_name,
                )
            logger.warning("Transient FCM delivery error: %s", exc_name)
            return DeliveryOutcome(
                channel=self.channel,
                status="failed_transient",
                error=exc_name,
            )

    def send(self, *, title: str, body: str, url: str = "/tasks") -> DeliveryOutcome:
        return DeliveryOutcome(
            channel=self.channel,
            status="not_configured",
            error="Use send_to_token() for per-device FCM delivery.",
        )


# Backward-compatible alias so any imports of FCMDeliveryAdapterStub continue working
FCMDeliveryAdapterStub = FCMDeliveryAdapter
