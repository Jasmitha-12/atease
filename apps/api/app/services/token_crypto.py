from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings


class TokenCryptoError(RuntimeError):
    """Raised when token encryption/decryption fails or TOKEN_ENCRYPTION_KEY is invalid."""


def _get_fernet(encryption_key: str | None = None) -> Fernet:
    raw_key = (encryption_key if encryption_key is not None else get_settings().token_encryption_key).strip()
    if not raw_key:
        raise TokenCryptoError("TOKEN_ENCRYPTION_KEY is not configured.")
    try:
        return Fernet(raw_key.encode("utf-8"))
    except Exception as exc:
        raise TokenCryptoError("TOKEN_ENCRYPTION_KEY is not a valid Fernet key.") from exc


def encrypt_token(plaintext: str, *, encryption_key: str | None = None) -> str:
    if not plaintext:
        raise TokenCryptoError("Cannot encrypt an empty token.")
    fernet = _get_fernet(encryption_key)
    return fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_token(ciphertext: str, *, encryption_key: str | None = None) -> str:
    if not ciphertext:
        raise TokenCryptoError("Cannot decrypt an empty ciphertext.")
    fernet = _get_fernet(encryption_key)
    try:
        return fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise TokenCryptoError("Failed to decrypt stored OAuth token (invalid key or corrupted ciphertext).") from exc
