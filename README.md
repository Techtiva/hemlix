# Hemlix

![Hemlix](public/brand/hemlix-logo.svg)


Webbtjänst för att maskera personuppgifter och sekretessuppgifter i dokument (PDF, DOCX, DOC) inför utlämnande av allmän handling.

1. Användaren loggar in med sitt organisationskonto (Azure AD / Entra ID).
2. Ett dokument laddas upp. Word konverteras till PDF, och sedan tar tjänsten fram förslag med svensk NER-modell (KB-BERT) och regler (personnummer, telefon, e-post, adresser, konton m.m.).
3. Användaren granskar förslagen: klicka på ord för att lägga till eller ta bort, shift-klicka för intervall och rita ytor för bilder och signaturer. Varje markering får en grund (t.ex. OSL 26:1).
4. **Maskera dokument** bränner in svarta fält och tar bort texten under dem ur PDF:en. Endast det maskerade dokumentet sparas, i 30 dagar.

## Arkitektur

| Tjänst          | Roll                                                                    |
| --------------- | ----------------------------------------------------------------------- |
| `app`           | Next.js 16 (UI, API, next-auth, mysql2). Enda exponerade tjänsten.      |
| `mariadb`       | Metadata, inställningar, audit-logg, maskerade PDF:er (LONGBLOB).       |
| `gotenberg`     | DOC/DOCX → PDF (LibreOffice).                                           |
| `redact-engine` | Python/FastAPI + PyMuPDF + KB-BERT: `/normalize`, `/analyze`, `/redact`. |
| `cleanup`       | Raderar maskerade dokument efter `RETENTION_DAYS` och övergivna utkast. |

Inga dokument lämnar infrastrukturen: modellen är inbakad i imagen och körs offline.

## Kom igång

1. Registrera en app i Entra ID med redirect-URI `http://localhost:3000/api/auth/callback/azure-ad`.
2. `cp .env.example .env` och fyll i värdena (`NEXTAUTH_SECRET`: `openssl rand -base64 32`).
3. `docker compose up --build -d`. Första bygget av `redact-engine` laddar ner modellen (~500 MB).
4. Öppna http://localhost:3000.

### Dev-inloggning (utan Azure)

Sätt `DEV_LOGIN_ENABLED=true` i `.env` för att kunna logga in med ett standardkonto (`dev` / `dev`, ändras med `DEV_LOGIN_USER` / `DEV_LOGIN_PASSWORD`). Azure-variablerna kan då lämnas tomma. Inloggningen loggas i audit-loggen som `dev-login`. **Slå aldrig på detta i produktion.**

### Lokal utveckling

Kör databasen, Gotenberg och motorn i Docker och öppna portarna (`3306`, `3001:3000`, `8000`) i compose. Kör sedan `npm install && npm run dev`.

## Inloggning och behörighet (RBAC)

Två roller finns: **Admin**, som har tillgång till `/admin`, och **User**. Rollen kontrolleras i proxyn för sidorna och mot databasen i varje API-anrop, så inaktiverade konton och ändrade roller gäller direkt.

| Metod                     | Roll hämtas från                                                       |
| ------------------------- | ---------------------------------------------------------------------- |
| Microsoft Entra ID (OIDC) | App-roller i appregistreringen (claim `roles`, värdena `Admin`/`User`) |
| SAML 2.0                  | Konfigurerbart attribut (standard: Entras role-claim)                  |
| Användarnamn/lösenord     | Sätts av en administratör under Administration → Användare             |
| Dev-inloggning            | `DEV_LOGIN_ROLE` (endast när `DEV_LOGIN_ENABLED=true`)                 |

På **Administration → Inloggning** väljer en administratör vilka metoder som är aktiverade och vilka som visas på inloggningssidan. En aktiverad men dold metod nås via `/login?method=entra|saml|local|all`. Konfigurationen sparas i databasen, och hemligheter (Entra client secret) krypteras med `CONFIG_ENCRYPTION_KEY`.

- **Entra ID:** skapa app-rollerna `Admin` och `User` i appregistreringen och tilldela dem under Enterprise applications. Redirect-URI: `{NEXTAUTH_URL}/api/auth/callback/azure-ad`.
- **SAML:** registrera SP-metadata från `{NEXTAUTH_URL}/api/saml/metadata` hos IdP:n (ACS: `/api/saml/acs`). Ange sedan IdP:ns SSO-URL och signeringscertifikat. Assertions måste vara signerade.
- **Första administratören:** sätt `BOOTSTRAP_ADMIN_USERNAME`/`BOOTSTRAP_ADMIN_PASSWORD`. Då skapas ett lokalt admin-konto vid start, och lokal inloggning aktiveras tills konfigurationen sparats.
- **Nödläge:** `AUTH_FORCE_LOCAL=true` tvingar på lokal inloggning om övriga metoder slutat fungera.

## Utseende och varumärke

- **Grafiskt tema (utvecklare):** [theme.tsx](theme.tsx) innehåller appnamn, undertitel, färgpalett, typsnitt, layout (sidhuvudets stil, loggans storlek), markeringsfärger i granskningsvyn och MUI-komponentstilar. Ändringar där slår igenom i hela appen.
- **Logga och favicon (administratörer):** under **Administration → Varumärke** kan en administratör ladda upp egen logga och favicon (PNG, SVG, WebP, JPEG, ICO, max 1 MB). Utan uppladdning används Hemlix-ikonen ([public/brand/](public/brand/)), och utan egen favicon används loggan. Uppladdade SVG-filer granskas: skript, händelseattribut och externa referenser avvisas, och bilderna serveras med en strikt CSP.

## Spårbarhet

- `redaction_items`: varje markering med kategori, källa (auto/manuell), beslut, **grund**, vem och när. Klartext sparas aldrig.
- `audit_log`: inloggning, uppladdning, ändringar, maskering (med SHA-256 för resultatet), nedladdning, radering och rensning.

## Kända begränsningar

- Inskannade PDF:er utan textlager får inga förslag (OCR är inte implementerat). Ytor kan markeras manuellt.
- Utdata är alltid PDF.

## Licens

Hemlix är fri programvara under [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). Kör du en
ändrad version som en nättjänst ska användarna kunna få källkoden till just den versionen. Sätt
`SOURCE_CODE_URL` i `.env`; länken "Källkod" på inloggningssidan och i sidfoten leder dit (via `/api/source`).

Hemlix är ett stöd i granskningen, inte en ersättning för den. Kontrollera alltid det maskerade
dokumentet innan det lämnas ut. Säkerhetsproblem rapporteras enligt [SECURITY.md](SECURITY.md).
