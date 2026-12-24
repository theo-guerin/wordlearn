# syntax=docker/dockerfile:1
FROM rust:1.100.1-trixie AS build
WORKDIR /build
ARG CARGO_BUILD_JOBS=2

COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY migrations ./migrations
COPY static/index.html ./static/index.html
RUN cargo build --release --locked --jobs "$CARGO_BUILD_JOBS"

FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 wordlearn \
    && useradd --uid 1000 --gid 1000 --no-create-home --shell /usr/sbin/nologin wordlearn \
    && install -d -o wordlearn -g wordlearn -m 0750 /data
WORKDIR /app

COPY --from=build /build/target/release/wordlearn /usr/local/bin/wordlearn
COPY static ./static
COPY linguistic-data ./linguistic-data

ENV WORDLEARN_LISTEN=0.0.0.0:8080 \
    WORDLEARN_DATABASE=/data/wordlearn.sqlite3

USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/wordlearn"]
