# 16GB RAM ফ্রি — খুঁজে পাওয়া অপশন + এই হোস্টিং ওয়েবসাইট

## 🔎 16GB RAM ফ্রি কোথায়? (যাচাই করা তথ্য, 2026)

| হোস্ট | RAM | CPU | ফ্রি সীমা | 24/7 হোস্টিং? |
|---|---|---|---|---|
| **GitHub Codespaces** | **16 GB** | 4-core | Personal Free: 120 core-hours = **30 ঘণ্টা/মাস** (4-core), 15GB storage। 30 মিনিট idle থাকলে auto-stop | ❌ ডেভ এনভায়রনমেন্ট |
| **Hugging Face Spaces (CPU Basic)** | **16 GB** | 2 vCPU, 50GB disk | হার্ডওয়্যার FREE, কিন্তু 2026 থেকে Gradio/Docker Space বানাতে PRO ($9) লাগে। ফ্রি অ্যাকাউন্ট: Static Spaces + সর্বোচ্চ 2টি ZeroGPU Gradio Space (অ্যাকাউন্ট >30 দিন, ভেরিফায়েড ইমেইল)। ~48h idle-এ sleep | ❌ sleep করে |
| **Oracle Cloud Always Free** | **24 GB** | 4 OCPU (Ampere ARM) | সত্যিকারের Always Free, 24/7 | ✅ **হ্যাঁ — একমাত্র আসল হোস্টিং** |
| bot-hosting.net (আপনার স্ক্রিনশট) | 256 MB | — | ফ্রি প্ল্যান expire হয় | ❌ |

👉 **সারসংক্ষেপ:** "16GB ফ্রি কনসোল" হিসেবে সবচেয়ে কাজের = **GitHub Codespaces 4-core/16GB** (টেস্টের জন্য, মাসে 30 ঘণ্টা)।
সত্যিকারের **24/7 ওয়েবসাইট/বট হোস্টিং** চাইলে = **Oracle Cloud Always Free 24GB VM**।

## 🚀 এই ওয়েবসাইটটা কী?

- bot-hosting.net-এর মতো **প্রিমিয়াম হোস্টিং ড্যাশবোর্ড** (Sidebar: Overview/Templates/Backups/Projects/Account, Deployments, Console/Files/Environment/AI/Domains/Backups/Settings tabs)
- **Console** ট্যাবে Pyodide দিয়ে ব্রাউজারেই Python বট চালানো যায় (START/STOP/RESTART, Shell/App input)
- Files / Environment / Domains / Backups / Settings — demo হিসেবে localStorage-এ সেভ হয়
- ⚠️ GitHub Pages-এ এটা **static demo dashboard**। আসল সার্ভার চালাতে নিচের Oracle ধাপগুলো লাগবে।

## 🖥️ অপশন 1 — Codespaces 16GB দিয়ে ফাস্ট টেস্ট (কার্ড লাগে না)

1. রিপো খুলুন: https://github.com/orpon6697-cloud/py-console
2. **Code → Codespaces → Create codespace** → মেশিন টাইপে **4-core / 16GB** বেছে নিন
3. টার্মিনালে: `python3 main.py`
4. ⚠️ 30 মিনিট idle থাকলে বন্ধ হয়ে যাবে; মাসে মোট ~30 ঘণ্টা (16GB মেশিনে)

## ☁️ অপশন 2 — Oracle 24GB VM-এ 24/7 হোস্টিং (আসল হোস্টিং)

1. https://oracle.com/cloud/free — ফ্রি অ্যাকাউন্ট (কার্ড ভেরিফিকেশন, Always Free-তে চার্জ হয় না)
2. **Compute → Instances → Create**: Image Ubuntu 24.04, Shape **VM.Standard.A1.Flex**, 4 OCPU, **24GB RAM**
3. SSH দিয়ে ঢুকে:
   ```bash
   git clone https://github.com/orpon6697-cloud/ariyan-glory-hosting.git
   cd ariyan-glory-hosting && sudo bash deploy-oracle.sh
   ```
4. Oracle Console-এ **VCN → Security List → Ingress Rule**: TCP port **80** খুলুন
5. ব্রাউজারে: `http://<PUBLIC_IP>/`
6. নিজের বট ফাইল দিন: `/opt/guild-glory-bot/main.py` → `sudo systemctl restart guild-glory-bot`

## 🔗 লিংক

- এই ড্যাশবোর্ড: https://orpon6697-cloud.github.io/ariyan-glory-hosting/
- প্রিমিয়াম ল্যান্ডিং: https://orpon6697-cloud.github.io/ariyan-glory-landing/
- লাইভ কনসোল: https://abc-copies-apparent-since.trycloudflare.com
- Admin panel: শুধু মালিকের Gmail দিয়ে সাইন ইন (password কোথাও দেখানো হয় না)
- VIP কিনতে: https://t.me/HG_CHEAT_VIP

## 📩 আসল Gmail OTP (Backend)

Frontend এখন POST `/api/auth/send-otp` + `/api/auth/verify-otp` কল করে।
Oracle VM-এ backend চালালে code **আসল Gmail inbox-এ** যাবে; GitHub Pages-এ থাকলে demo code স্ক্রিনে দেখাবে।

```bash
# Oracle VM-এ, একবার:
cd otp-backend && npm install
# Gmail App Password বানান: Google Account -> Security -> 2-Step Verification -> App passwords
SMTP_USER=your@gmail.com SMTP_PASS=your-16-char-app-password node server.js &
# nginx দিয়ে একই ডোমেইনের /api/ -> 127.0.0.1:20003 proxy করুন
```

⚠️ Gmail-এর **সাধারণ account password কখনো কোডে/সাইটে বসাবেন না** — শুধু server env-এ App Password দিন।

### Oracle VM-এ অটো-সেটআপ (সবচেয়ে সহজ)
`deploy-oracle.sh` এখন OTP backend-ও auto-setup করে: Node.js install → `/opt/ariyan-otp-backend` → systemd service `ariyan-otp-backend` → nginx `/api/` proxy (127.0.0.1:20003)।
প্রথমবার চালানোর পর শুধু এই একটা কাজ বাকি থাকে:
```bash
sudo nano /etc/ariyan-otp.env   # SMTP_PASS= তে Gmail App Password বসান
sudo systemctl restart ariyan-otp-backend
sudo systemctl status ariyan-otp-backend
```
তারপর website থেকে "Send code" দিলেই OTP আসল Gmail inbox-এ যাবে।
