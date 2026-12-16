# ---- Build stage ----
FROM golang:1.27-alpine AS builder
WORKDIR /src
RUN apk add --no-cache git make protobuf gcc musl-dev \
    && go install github.com/bufbuild/buf/cmd/buf@v1.75.0
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN cd protos && buf generate --template buf.gen.backend.yaml
RUN CGO_ENABLED=1 go build -o /pkl-server ./cmd/server

# ---- Runtime stage ----
FROM alpine:3.20
RUN apk add --no-cache ca-certificates sqlite-libs
WORKDIR /app
COPY --from=builder /pkl-server .
COPY .env .env
EXPOSE 8080 50051
ENTRYPOINT ["./pkl-server"]