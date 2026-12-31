FROM node:26-slim

WORKDIR /app
ENV NODE_ENV=production

# Dependencies first, so this layer is cached until package-lock.json changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

# Run as the image's unprivileged user, not root.
USER node

EXPOSE 3002
CMD ["node", "index.js"]
