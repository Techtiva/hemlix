# Säkerhet

Hemlix hanterar personuppgifter och sekretessuppgifter. Vi tar rapporter om säkerhetsbrister på
största allvar.

## Rapportera en sårbarhet

**Skapa inte ett publikt ärende (issue) för säkerhetsbrister.**

Rapportera i stället privat via GitHubs funktion för säkerhetsrapporter: fliken *Security* i
repot → *Report a vulnerability*. Beskriv gärna:

- vad som är fel och vilken påverkan det kan få (t.ex. att maskerad text går att återskapa,
  att en användare kan nå någon annans dokument eller att inloggningen kan kringgås),
- hur felet kan återskapas, steg för steg,
- vilken version eller commit du testade.

Använd aldrig riktiga personuppgifter eller verkliga handlingar i en rapport. Använd påhittade
uppgifter, t.ex. Skatteverkets testpersonnummer.

Vi bekräftar att vi tagit emot rapporten så snart vi kan, håller dig informerad om arbetet och
nämner dig gärna när felet är åtgärdat, om du vill.

## Versioner som får säkerhetsrättningar

Endast den senaste versionen på grenen `main` får säkerhetsrättningar.

## Drift – viktigt att tänka på

- Sätt aldrig `DEV_LOGIN_ENABLED=true` i produktion.
- Använd starka, unika värden för `NEXTAUTH_SECRET`, `CONFIG_ENCRYPTION_KEY` och databaslösenorden.
- Exponera bara tjänsten `app`. Databasen, Gotenberg och `redact-engine`
  ska bara nås på det interna nätet.
- Kontrollera alltid det maskerade dokumentet innan det lämnas ut. Förslagen från AI-modellen och
  reglerna är ett stöd och kan missa uppgifter.
