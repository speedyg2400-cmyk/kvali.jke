# Kvali..Jke – faste ejendomme, ugeskema og automatiske daglige kontrolsager

Denne version er lavet til den rigtige arbejdsgang:

- Ejendomme ligger fast i systemet
- Admin tildeler en fast ejendom til en medarbejder
- Admin vælger ugedage, fx mandag/onsdag/fredag
- Systemet opretter automatisk en ny daglig kontrolsag på de valgte dage
- Medarbejderen ser “Mine ejendomme i dag”
- Hver dags kontrol gemmes separat i historik
- Ejendommen skal ikke oprettes igen

## Standard admin-login

- Email: `admin@kvali-jke.dk`
- Kode: `admin123`

Første gang skal admin oprette en ny kode.

## Medarbejder-login

Admin opretter medarbejder med:
- navn
- email/login
- midlertidig kode

Medarbejderen skal selv oprette ny kode ved første login.

## Lokal start på Windows

1. Installer Node.js
2. Pak ZIP-filen ud
3. Dobbeltklik på `START-WINDOWS.bat`
4. Appen åbner i browseren

## Render

Build command:

```txt
npm install
```

Start command:

```txt
npm start
```

## Render Disk

Mount path:

```txt
/opt/render/project/src/data
```

Det gør, at `data/db.json` og `data/uploads` bevares.

## Vigtigt

På Render Free uden disk kan data blive slettet ved genstart/deploy. Brug Render Disk eller database til drift.


## NY RETTET VERSION

Denne version er pakket på ny med:
- Synlige felter: Adresse, Postnummer og By.
- Knappen “Slet ejendom” under Faste ejendomme sletter ejendommen permanent.
- Sletning fjerner også skemaer, daglige sager, billeder og historik for den ejendom.
- Service worker-cache er slået fra/afregistreres, så browseren ikke viser en gammel version.
