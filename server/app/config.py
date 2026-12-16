from functools import lru_cache
from pathlib import Path
from typing import Literal
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "development"
    secret_key: str = "local-development-key"
    database_url: str = "sqlite:///./data/renoflow.db"
    upload_dir: str = "./data/uploads"
    max_upload_bytes: int = 20 * 1024 * 1024
    ai_prompts_dir: str = str(Path(__file__).resolve().parents[2] / "ai-prompts")
    ai_provider: Literal["openai", "ollama"] = "openai"
    ai_base_url: str = "http://localhost:11434/v1"
    ai_api_key: str = ""
    ai_model: str = "qwen2.5:7b"
    ai_fallback_base_url: str = ""
    ai_fallback_api_key: str = ""
    ai_fallback_model: str = ""
    ai_vision: bool = False
    ai_timeout: float = 60
    ai_max_tokens: int = 5000
    ai_reasoning_effort: str = ""
    ai_max_retries: int = 2
    ai_retry_backoff_seconds: float = 0.5
    ai_enable_tools: bool = True
    ai_max_tool_rounds: int = 3
    ai_embedding_provider: Literal["hash", "openai"] = "hash"
    ai_embedding_base_url: str = ""
    ai_embedding_api_key: str = ""
    ai_embedding_model: str = "text-embedding-bge-m3"
    ai_embedding_dim: int = 1024
    ai_rerank_url: str = ""
    ai_rerank_api_key: str = ""
    ai_rerank_model: str = ""
    rag_min_vector_score: float = 0.48
    rag_min_bm25_score: float = 1.5
    rag_min_hash_vector_score: float = 0.15
    ai_vision_max_images: int = 4
    ai_vision_max_edge: int = 1280
    ai_vision_max_bytes: int = 450_000
    ai_vision_jpeg_quality: int = 82
    ai_image_base_url: str = ""
    ai_image_api_key: str = ""
    ai_image_model: str = ""
    ai_image_size: str = "1536x1024"
    ai_image_edit_mode: Literal["auto", "edits", "generations"] = "auto"
    ai_asr_base_url: str = ""
    ai_asr_api_key: str = ""
    ai_asr_model: str = "large-v3-turbo"
    ai_asr_timeout: float = 45.0
    ai_fast_model: str = ""
    ai_semantic_guardrail: bool = False
    ai_input_cost_per_1m: float = 0.0
    ai_output_cost_per_1m: float = 0.0
    cors_origins: str = "http://localhost:4188,http://localhost:5174,http://localhost:5173"
    wechat_app_id: str = ""
    wechat_app_secret: str = ""
    wechat_api_base_url: str = "https://api.weixin.qq.com"
    wechat_timeout_seconds: float = 8.0
    bootstrap_admin_login: str = ""
    bootstrap_admin_password: str = ""
    demo_mode: bool = False
    demo_max_analyses_per_day: int = 30
    demo_rate_limit_per_minute: int = 10
    daily_token_budget_per_org: int = 0

    model_config = SettingsConfigDict(env_file=".env", extra="ignore", case_sensitive=False)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
