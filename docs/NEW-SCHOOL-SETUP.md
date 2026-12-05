# Setting up this system for another school

Each school gets **its own copy of the website**: its own website address, its own database, its own admin and
teachers. Nothing is shared with Matha (or any other school), so one school can never see
another school's students or marks.

The code is the same for every school. What makes it "yours" is **Admin → School details**
(name, logo, address, phone numbers, academic year). Nothing in the code needs editing.

> **Never** run `server/seed.js`, `server/prisma/seed.js` or `server/wipe_for_production.js`
> for a new school. They create demo users with known passwords, or wipe a database. Use the
> steps below instead.

---

## What you need for each school

| What | Where | Notes |
|---|---|---|
| A database | [Aiven](https://aiven.io) → new PostgreSQL service | A **new, empty** one per school. Never reuse another school's. |
| A website | [Render](https://render.com) → New → Web Service | Same GitHub repository as Matha. |
| An address | Their domain, e.g. `portal.theirschool.in` | Optional at first: Render gives a free `*.onrender.com` address. |
| WhatsApp (optional) | RichAutomate account | Each school has its own account, key and approved message templates. |
| AI assistant (optional) | Anthropic API key | Only if they want the assistant. Their own key and budget. |

## Steps

### 1. Database
1. In Aiven, create a new PostgreSQL service for the school.
2. Copy its **Service URI** (it ends with `?sslmode=require`). Keep it private.

### 2. Website on Render
1. Render → **New → Web Service** → pick this same GitHub repository, and set **Branch** to
   `multi-school` (the version with the setup guide). Matha's own service stays on `main`, so it is
   not changed until you decide to merge `multi-school` into `main`.
2. Settings:
   - **Build command:** `npm run build`
   - **Start command:** `node server/index.js`
3. Environment variables (Render → Environment):

   | Name | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `PORT` | `5000` |
   | `DATABASE_URL` | the new school's Aiven URI |
   | `JWT_SECRET` | a new long random text (run `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`). **Different for every school.** |
   | `SETUP_KEY` | any secret word (optional). The create-account page then asks for it, so a stranger who finds the address first cannot claim the site. |
   | `CLIENT_URL` | the school's website address, e.g. `https://portal.theirschool.in` |
   | `RICHAUTOMATE_API_KEY` | their WhatsApp key (skip if they don't use WhatsApp yet) |
   | `ANTHROPIC_API_KEY` | their assistant key (skip if not wanted) |

4. Deploy. The first deploy builds the website and creates all the database tables by itself.

### 3. The first admin
Open the new site's address. A brand-new site has **no login yet**, so the first page says
**Create your admin account** (name, email, a password of 10+ characters). The school chooses its
own password, signs in automatically and goes straight into the setup guide. This only works while
the site has no users; after that the page is the normal sign-in.

To stop a stranger who finds the address first from claiming it, you can add an environment
variable `SETUP_KEY` (any secret word) on Render. The create-account page then also asks for that
key. Remove it afterwards if you like.

Fallback (no browser needed): in Render → **Shell**, run
`ADMIN_NAME="Principal" ADMIN_EMAIL="admin@theirschool.in" ADMIN_PASSWORD="a-long-password" node server/scripts/create-admin.js`.

Until the guide is finished, the site shows the neutral name "Your School", never Matha's.

### 4. Their address
- Render → **Settings → Custom Domains** → add `portal.theirschool.in`, then add the DNS record Render shows at their domain provider.
- For the public results page, also add `results.theirschool.in` pointing to the same service. Any address that starts with `results.` shows the parents' results page directly.

### 5. The school's admin follows the setup guide
The first time the admin logs in, the website opens a **step-by-step guide** by itself (nothing to turn on):

1. **Logo and school name** (a short name is suggested)
2. **Address, phone numbers and academic year**
3. **Classes** (tick LKG, UKG, Class 1 … Class 10, or type their own names)
4. **Subjects** (tick the common ones, choose which classes have them)
5. **Done**: a short list of what is left, then **Enter the app**

Each step saves when **Next** is pressed. If the admin closes the page, the guide opens again at
the first empty step. They can press **Skip the guide** and do it later from the menu.
Afterwards, from the menu: **Teachers**, **Students** (type them in or upload a list),
**Grading**, then create the first **Exam**. The logo, name, address and phones can be changed
any time in **School details**.

Report cards, the login page, the parents' results page, messages, the app download page and the
assistant all use these details automatically.

### 6. WhatsApp messages (optional)
Messages to parents go through the school's own RichAutomate account. The message templates
must be approved there first (the names used by the system are listed in the server code under
`WHATSAPP_*_TEMPLATE`). Until then the system works fully without sending WhatsApp.

### 7. The Student App (parents' phone app)
There is **one Android app for every school**. It does not need a new build per school. On first
opening, the parent types their school's web address (for example `mathaschool.in` or
`portal.theirschool.in`). The app checks it, shows the school's name and logo, asks "Is this your
school?", remembers it, and then shows that school's sign-in. The name, logo and place inside the
app come from the school's own **School details**.

For a new school the admin only has to:
1. Finish the setup guide (the last page shows the **address to give parents**, with a Copy button).
2. Open **Admin → Student App**, paste the app download link, and print or send the invite slips.
3. Tell parents: install the app, type the address, sign in with the code on the slip.

Parents already signed in on an older version keep working without being asked.
The phone icon and the loading screen are fixed when the app is built, so they cannot change per
school. The neutral shared app lives in `mobile/schools/app` (a plain book icon, the name
"School App"). To publish it:
1. Pick the final app name and app id in `mobile/schools/app/school.json` (the id, for example
   `in.schoolapp.connect`, cannot be changed once it is on the Play Store).
2. Create its Expo project (`SCHOOL=app npx eas init`) and put its id in `school.json`.
3. Optional: add a Firebase `google-services.json` for push notifications in that folder.
4. Build: `SCHOOL=app npx eas build -p android --profile production`.

Matha's own app (`in.mathaschool.app`) keeps working as it is; build it with no `SCHOOL` set.
Push notifications go through the same Expo project for every school that uses the shared app.

## Each school's checklist

- [ ] Own Aiven database (empty) and `DATABASE_URL` set
- [ ] Own `JWT_SECRET` (not copied from another school)
- [ ] `CLIENT_URL` set to the school's own address
- [ ] First admin account created on the site (own password)
- [ ] Setup guide finished (logo, name, address, phones, academic year, classes, subjects)
- [ ] Teachers and students added, grading checked
- [ ] Student App: link added under Admin → Student App; parents told the school address
- [ ] Database backups on (see `docs/BACKUP-RESTORE.md`, one per school)

## Study helper (optional)

The Student App can include a study chatbot (named **Bob** by default). It is off until the school
switches it on in **Admin → Study helper**. It needs `ANTHROPIC_API_KEY` in Render → Environment
(type it there yourself, never in chat). Optional: `BOT_MONTHLY_BUDGET_USD` (default 5) stops the helper
for the month when that much has been spent, and `BOT_MODEL` to pick the AI model. The school chooses the
board (AP State, CBSE and others), languages, daily question limit and whether questions are saved for
30 days (off by default). Children can tap "This looks wrong"; those reports appear in the same page.
Reading answers aloud needs a fresh build of the Student App (it uses the phone's own free voice).

## Updating all schools

Every Render service connected to this repository deploys when code is pushed, so a new feature
reaches every school. The database tables update themselves on each deploy. If you ever want a
school to stay on an older version, turn **Auto-Deploy** off on that school's service.
