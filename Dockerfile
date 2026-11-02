FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-alpine AS api
WORKDIR /api
COPY api/go.mod api/go.sum ./
RUN go mod download
COPY api/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /datengin ./cmd/server

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 app
COPY --from=api /datengin /usr/local/bin/datengin
COPY --from=web /web/dist /srv/web
ENV WEB_DIR=/srv/web UPLOAD_DIR=/data/uploads PORT=8080
RUN mkdir -p /data/uploads && chown -R app /data
USER app
EXPOSE 8080
CMD ["datengin"]
