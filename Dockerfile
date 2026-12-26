# Crustea Portal - image produksi multi-stage (output standalone Next.js).
# Perintah build & run untuk Vio tetap 100% sama:
#
#   docker build \
#     --build-arg NEXT_PUBLIC_SUPABASE_URL=https://<proyek>.supabase.co \
#     --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key> \
#     -t crustea-portal .
#   docker run -d -p 3001:3001 -e SESSION_SECRET=<acak, min. 32 karakter> crustea-portal
#
# SESSION_SECRET rahasia dan hanya dibaca saat berjalan (jangan jadikan build-arg). Lihat docs/HANDOVER-VIO.md 3a.

# ==========================================
# Tahap 1: Install dependencies
# ==========================================
FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

# ==========================================
# Tahap 2: Build Next.js (standalone)
# ==========================================
FROM node:22-alpine AS builder
WORKDIR /app

ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
ENV NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Validasi konfigurasi Supabase sebelum build
RUN test -n "$NEXT_PUBLIC_SUPABASE_URL" \
    && test -n "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"

RUN npm run build

# ==========================================
# Tahap 3: Image runtime minimal (tanpa devDependencies & cache build)
# ==========================================
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3001
ENV HOSTNAME=0.0.0.0

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

EXPOSE 3001

CMD ["node", "server.js"]
