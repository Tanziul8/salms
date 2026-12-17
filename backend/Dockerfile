FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /data/private_media && chown -R node /data
USER node
ENV PRIVATE_MEDIA_ROOT=/data/private_media PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "npx knex migrate:latest && node src/server.js"]
