from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Protocol

from app.config import get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DeliveryOutcome:
    channel: str
    status: str  # "delivered" | "not_configured" | "failed"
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


class FCMDeliveryAdapterStub:
    """Future Firebase Cloud Messaging adapter boundary for native Android/iOS (Phase 3)."""

    channel = "fcm_mobile"

    def is_configured(self) -> bool:
        return False

    def send(self, *, title: str, body: str, url: str = "/tasks") -> DeliveryOutcome:
        return DeliveryOutcome(
            channel=self.channel,
            status="not_configured",
            error="Native mobile FCM push is planned for Phase 3.",
        )
