FROM node:20-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends poppler-utils ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /backend-app
COPY package*.json ./
RUN npm install --omit=dev
COPY src ./src

ENTRYPOINT ["node", "src/index.js"]