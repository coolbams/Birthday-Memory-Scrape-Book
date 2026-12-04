import os

import uvicorn


def main() -> None:
    """Run the FastAPI backend locally for development."""
    port = int(os.getenv("PORT", "8001"))
    uvicorn.run("birthday_webpage.app:app", host="127.0.0.1", port=port, reload=True)
