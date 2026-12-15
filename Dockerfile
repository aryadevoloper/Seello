FROM node:20-alpine
WORKDIR /app
COPY package.json server.js ./
ENV DATA_DIR=/data PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
