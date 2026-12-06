# Pinned base image: reproducible, zero npm dependencies to resolve.
FROM node:22.12.0-alpine3.21
WORKDIR /app
COPY package.json package-lock.json ./
COPY src ./src
COPY web ./web
COPY scripts ./scripts
COPY data ./data
COPY tests ./tests
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
# Runs the full test suite, prices the sample book, benchmarks, then serves the desk UI.
CMD ["npm", "run", "demo"]
