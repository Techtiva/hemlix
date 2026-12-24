# Namnlistor för redact-engine

Lägg textfiler (`*.txt`, UTF-8) här med **ett namn per rad**, t.ex. `fornamn.txt` och `efternamn.txt`.
Rader som börjar med `#` ignoreras. Står det fler kolumner på raden (t.ex. `Sami;123` från en CSV)
används bara första kolumnen.

Listorna läses när redact-engine startar: `docker compose restart redact-engine`.

Så används de: två–fyra ord i följd på samma rad, med stor begynnelsebokstav, där det första finns i
listan föreslås som personnamn ("Sami Holm" om "Sami" finns i listan). Lägg därför främst in förnamn. Ett ensamt ord räcker inte, eftersom många namn också
är vanliga ord.