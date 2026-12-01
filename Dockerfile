ARG PYTHON_IMAGE=python:3.12-slim-bookworm

FROM ${PYTHON_IMAGE} AS builder

ARG OPENJARVIS_COMMIT=6656b7fed28e2ff1efa4e77987cf351f2d71eec0

ENV CARGO_HOME=/usr/local/cargo \
    RUSTUP_HOME=/usr/local/rustup \
    PATH=/usr/local/cargo/bin:/opt/venv/bin:$PATH \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_PYTHON_DOWNLOADS=never \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY --from=ghcr.io/astral-sh/uv:0.13.8 /uv /uvx /bin/

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential ca-certificates curl git \
    && rm -rf /var/lib/apt/lists/*

RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs -o /tmp/rustup-init \
    && sh /tmp/rustup-init -y --profile minimal --default-toolchain 1.89 --component rustfmt --component clippy \
    && rm /tmp/rustup-init

RUN git init /opt/openjarvis \
    && git -C /opt/openjarvis remote add origin https://github.com/open-jarvis/OpenJarvis.git \
    && git -C /opt/openjarvis fetch --depth=1 origin "${OPENJARVIS_COMMIT}" \
    && git -C /opt/openjarvis checkout --detach FETCH_HEAD \
    && test "$(git -C /opt/openjarvis rev-parse HEAD)" = "${OPENJARVIS_COMMIT}"

WORKDIR /opt/openjarvis

RUN uv sync --locked --no-editable --extra inference-google --extra server

RUN VIRTUAL_ENV=/opt/venv uvx --from maturin==1.16.0 maturin develop \
    --uv --release --locked --manifest-path rust/crates/openjarvis-python/Cargo.toml

COPY backend/requirements.txt /tmp/backend-requirements.txt
RUN uv pip install --python /opt/venv/bin/python -r /tmp/backend-requirements.txt

WORKDIR /app/backend
COPY backend/autodash_ai/ /app/backend/autodash_ai/
COPY backend/openjarvis.config.example.toml /app/backend/openjarvis.config.example.toml
COPY backend/tests/ /app/backend/tests/

RUN /opt/venv/bin/python -c "import openjarvis; import openjarvis_rust" \
    && PYTHONPATH=/app/backend /opt/venv/bin/python -m unittest discover -s /app/backend/tests -v

FROM ${PYTHON_IMAGE} AS runtime

ENV PATH=/opt/venv/bin:$PATH \
    PYTHONPATH=/app/backend \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/home/autodash \
    AUTODASH_AI_HOST=0.0.0.0 \
    PORT=8001 \
    AUTODASH_OPENJARVIS_CONFIG=/app/backend/openjarvis.config.example.toml

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libgcc-s1 libstdc++6 passwd \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home --home-dir /home/autodash --shell /usr/sbin/nologin autodash

WORKDIR /app/backend

COPY --from=builder /opt/venv /opt/venv
COPY --from=builder --chown=10001:10001 /app/backend/autodash_ai /app/backend/autodash_ai
COPY --from=builder --chown=10001:10001 /app/backend/openjarvis.config.example.toml /app/backend/openjarvis.config.example.toml

USER 10001:10001

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.getenv('PORT', '8001') + '/health', timeout=3)" || exit 1

CMD ["python", "-m", "autodash_ai"]
