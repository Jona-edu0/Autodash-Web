import os

import uvicorn


def main() -> None:
    host = os.getenv("AUTODASH_AI_HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8001"))
    if not 1 <= port <= 65535:
        raise ValueError("PORT debe estar entre 1 y 65535.")

    uvicorn.run("autodash_ai.app:app", host=host, port=port)


if __name__ == "__main__":
    main()
