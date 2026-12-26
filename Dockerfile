FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY moi_toi ./moi_toi
RUN pip install --no-cache-dir . && useradd --create-home web && mkdir /data && chown web /data
USER web
ENV MOITOI_DB=/data/moitoi.db MOITOI_SECURE=1
VOLUME /data
EXPOSE 8600
CMD ["moi-toi", "serve", "--host", "0.0.0.0"]
