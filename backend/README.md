# Wholesale POS: Backend

NestJS + TypeScript, PostgreSQL + Prisma, JWT, Socket.IO, Redis, Swagger (`/docs`).

## Apne computer par chalana
Chahiye: Node 20+, PostgreSQL 14+, Redis.

```bash
# 1. database (ek dafa)
sudo -u postgres psql -c "CREATE ROLE pos LOGIN PASSWORD 'CHANGE_DB_PASSWORD'"
sudo -u postgres createdb -O pos pos

# 2. backend
cd backend
cp .env.example .env      # DB password, JWT_SECRET, SUPER_ADMIN_EMAIL/PASSWORD bharein
npm ci
npm run build
npm run db:migrate
npm run db:seed           # pehla super admin banata hai
npm start

# 3. frontend (doosri terminal)
cd frontend
cp .env.example .env
npm ci && npm run dev
```
Super admin se login karein, "User Management" se shop account banayein. Shop admin apne order takers khud banata hai.

## VPS par lagana (Ubuntu + Nginx)
1. `apt install nginx postgresql redis-server certbot python3-certbot-nginx` aur Node 22 install karein.
2. Code `/var/www/pos` mein rakhein, upar wale steps chalayein (`npm start` ke bajaye neeche service).
3. `.env` mein: `CORS_ORIGIN=https://app.aapkadomain.com`, `SWAGGER_ENABLED=false`.
4. Frontend: `frontend/.env` mein `VITE_API_URL=https://api.aapkadomain.com`, phir `npm ci && npm run build`.
5. `cp deploy/pos-api.service /etc/systemd/system/ && systemctl enable --now pos-api`
6. `deploy/nginx.conf` mein domain badal kar `/etc/nginx/conf.d/pos.conf` mein rakhein, `nginx -t && systemctl reload nginx`, phir `certbot --nginx`.
7. Rozana backup lagayein: `pg_dump -Fc pos > pos-$(date +%F).dump`

Port 3000, 5432 aur 6379 internet par na kholein.

## Test
Server chalta ho to **khali test database** par: `API_URL=... SUPER_ADMIN_EMAIL=... SUPER_ADMIN_PASSWORD=... npm run test:e2e`
(yeh test accounts aur data banata hai, live database par na chalayein).

## Qawaid jo backend khud lagata hai
- Har shop ka data alag hai.
- Order par stock kam hota hai; cancel/delete par wapas aata hai; stock se zyada bik nahi sakta.
- Udhar order ka khata khud banta aur update hota hai.
- Order taker ko khareed qeemat nazar nahi aati aur woh qeemat badal nahi sakta.
- Locked ya expiry guzar chuke account band ho jate hain.
- Passwords sirf hash ho kar save hote hain (super admin unhein dekh nahi sakta, naya set kar sakta hai).

## Abhi shamil nahi
- WhatsApp bot (Settings page par "disconnected" dikhega).
- Purane backend ka data is database mein laana.
- Super admin dashboard ke "billing run", "diagnostics", "broadcast" sirf frontend ke demo hain.
- Dashboard cards ke chhote badges (jaise "↑ 12.5%", "+34 today") frontend mein likhe hue farzi numbers hain.
- "Forgot password" ka screen app mein juda hua nahi; admin/super admin naya password set karta hai.
- Purchase ko edit ya delete karne se stock khud wapas theek nahi hota (frontend ka pehle wala tareeqa). Stock Product Management page se theek karein.
