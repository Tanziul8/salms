"""AI provider wrapper (SRS 7.1). Swap providers by adding a class here and setting AI_PROVIDER.

The API key is read from server-side settings only and never reaches the browser.
"""
import json
import re

import httpx
from django.conf import settings


class AIUnavailable(Exception):
    def __init__(self, reason: str = "ai_unavailable"):
        super().__init__(reason)
        self.reason = reason


class BaseProvider:
    name = "base"

    def generate_json(self, system: str, prompt: str) -> dict:
        raise NotImplementedError


class DisabledProvider(BaseProvider):
    name = "none"

    def generate_json(self, system, prompt):
        raise AIUnavailable("ai_not_configured")


class GeminiProvider(BaseProvider):
    name = "gemini"
    URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def __init__(self, api_key: str, model: str, timeout: float):
        self.api_key, self.model, self.timeout = api_key, model, timeout

    def generate_json(self, system, prompt):
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.3, "responseMimeType": "application/json", "maxOutputTokens": 1200},
        }
        try:
            r = httpx.post(self.URL.format(model=self.model), headers={"x-goog-api-key": self.api_key}, json=body, timeout=self.timeout)
        except httpx.HTTPError:
            raise AIUnavailable("ai_network_error")
        if r.status_code == 429:
            raise AIUnavailable("rate_limited")
        if r.status_code >= 400:
            raise AIUnavailable(f"ai_http_{r.status_code}")
        try:
            text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
            return parse_json(text)
        except (KeyError, IndexError, ValueError, TypeError):
            raise AIUnavailable("ai_bad_response")


def parse_json(text: str) -> dict:
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text)
    data = json.loads(text)
    if not isinstance(data, dict):
        raise ValueError("expected an object")
    return data


def get_provider() -> BaseProvider:
    if settings.AI_PROVIDER == "gemini" and settings.GEMINI_API_KEY:
        return GeminiProvider(settings.GEMINI_API_KEY, settings.GEMINI_MODEL, settings.AI_TIMEOUT_SECONDS)
    return DisabledProvider()
