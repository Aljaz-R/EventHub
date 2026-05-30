# EventHub - brezstrežniški sistem za organizacijo dogodkov

EventHub je primer sistema, izdelanega s pristopom **Functions as a Service
(FaaS)**. Uporabniki se prijavijo s Firebase Authentication, nato pa lahko
ustvarjajo dogodke, rezervirajo mesta, nalagajo priponke in prejemajo
obvestila. Projekt vključuje odziven spletni vmesnik v ogrodju **Vue 3**,
lokalni zagon s Firebase Emulator Suite in konfiguracijo za uvedbo v Firebase.

## Funkcionalnosti

Projekt podpira več kot zahtevanih pet glavnih funkcionalnosti:

| Funkcionalnost | Funkcije |
| --- | --- |
| Avtentikacija in uporabniški profil | Firebase Auth, `getMyProfile`, `updateMyProfile` |
| Upravljanje dogodkov | `createEvent`, `listEvents`, `updateEvent`, `onEventCreated` |
| Prijave na dogodke | `createBooking`, `cancelBooking`, `listMyBookings`, `onBookingCreated`, `onBookingUpdated` |
| Upravljanje priponk | `uploadAttachment`, `deleteAttachment`, `onAttachmentUploaded`, `onAttachmentDeleted` |
| Obvestila | `deliverNotification`, `listMyNotifications` |
| Samodejni opomniki | `sendEventReminders` |
| Spletni vmesnik | Vue 3 aplikacija v mapi `public`, Firebase Hosting |

Za demonstracijo zdravja sistema je dodana še javna funkcija `health`.

## Spletni vmesnik

Frontend v mapi [public](./public) uporablja ogrodje Vue 3 in Firebase Web SDK.
Prek zaščitenih API klicev omogoča:

- registracijo, prijavo in odjavo s Firebase Authentication;
- pregled in ustvarjanje dogodkov;
- prijavo na dogodek in preklic prijave;
- urejanje uporabniškega profila;
- nalaganje PDF, PNG ali JPEG priponk za lastne dogodke;
- pregled asinhronih Pub/Sub obvestil.

Konfiguracija frontenda je v [public/config.js](./public/config.js). Privzeto je
nastavljena za lokalne emulatorje.

## Dogodkovna arhitektura

Uporabljenih je pet različnih vrst dogodkov:

| Vrsta dogodka | Primer v projektu |
| --- | --- |
| Uporabniški in HTTP dogodki | zaščiteni klici za profil, dogodke, prijave in priponke |
| Podatkovne spremembe | Firestore sprožilci ob ustvarjanju dogodka in spremembah prijav |
| Shramba in datoteke | Storage sprožilca ob nalaganju in brisanju priponke |
| Sporočila in obveščanje | Pub/Sub tema `eventhub-notifications` in funkcija `deliverNotification` |
| Časovni dogodki | dnevni urnik `sendEventReminders` ob 08:00 |

```mermaid
flowchart LR
  A["Uporabnik"] -->|"Firebase Auth žeton"| H["Zaščitene HTTP funkcije"]
  H --> D["Cloud Firestore"]
  H --> S["Cloud Storage"]
  D -->|"Firestore sprožilci"| P["Pub/Sub tema"]
  S -->|"Storage sprožilci"| D
  C["Časovni sprožilec"] --> P
  P --> N["deliverNotification"]
  N --> D
```

Varnostna pravila v [firestore.rules](./firestore.rules) in
[storage.rules](./storage.rules) preprečujejo neposredne nepooblaščene zapise.
HTTP funkcije preverijo Firebase Auth Bearer žeton. Operacije prijav uporabljajo
Firestore transakcije, zato kapacitete dogodkov ostanejo pravilne tudi pri
sočasnih zahtevah.

## Lokalni zagon

### Predpogoji

- Node.js 22
- Java JDK 21 za Firebase emulatorje

Firebase trenutno še navaja JDK 11 kot minimum, vendar dokumentacija opozarja,
da bo Firestore emulator zahteval Java 21. Zato je za novo namestitev smiselna
različica 21. Glej uradni navodili za
[Emulator Suite](https://firebase.google.com/docs/emulator-suite/install_and_configure)
in [Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore).

Na sistemu Windows uporabi `npm.cmd`, če PowerShell ne dovoli izvajanja
`npm.ps1`.

### Namestitev

```powershell
cd functions
npm.cmd install
```

### Zagon emulatorjev

Iz mape `functions` zaženi:

```powershell
npm.cmd run serve
```

Odprejo se:

| Storitev | URL |
| --- | --- |
| Spletni vmesnik | `http://127.0.0.1:5500` |
| HTTP funkcije | `http://127.0.0.1:5100/demo-eventhub/europe-west1` |
| Authentication emulator | `http://127.0.0.1:9099` |
| Firestore emulator | `http://127.0.0.1:8080` |
| Pub/Sub emulator | `http://127.0.0.1:8090` |
| Storage emulator | `http://127.0.0.1:9199` |

Podatke med zagoni lahko ohraniš z:

```powershell
npm.cmd run serve:import
```

### Hitra demonstracija

Ko emulatorji tečejo, v drugem PowerShell oknu iz korenske mape projekta
zaženi:

```powershell
.\scripts\demo.ps1
```

Skript registrira oziroma prijavi uporabnika, posodobi profil, ustvari dogodek,
ustvari prijavo, naloži priponko in izpiše obvestila.

Emulator UI je v [firebase.json](./firebase.json) privzeto izklopljen, ker lahko
njegov prvi prenos v nekaterih okoljih obstane. Ko so paketi uspešno preneseni,
ga lahko po želji vključiš z nastavitvijo `"enabled": true` in odpreš na
`http://127.0.0.1:4000`.

Za demonstracijo spletnega vmesnika odpri `http://127.0.0.1:5500`. Ob prvi
uporabi izberi registracijo ali uporabi račun, ki ga je pripravil demo skript:

```text
demo.eventhub@example.com
Demo123!
```

## Postman

Uvozi datoteki:

- [EventHub.postman_collection.json](./postman/EventHub.postman_collection.json)
- [Local.postman_environment.json](./postman/Local.postman_environment.json)

Izberi okolje **EventHub Local** in zahteve zaganjaj po vrsti. Zahtevi za
registracijo in prijavo samodejno shranita `token`, ustvarjanje dogodka pa
shrani `eventId`.

## Ročno testiranje časovnega sprožilca

Funkcija `sendEventReminders` poišče dogodke, ki se bodo začeli v naslednjih
24 urah. Pri lokalnem testiranju jo lahko sprožiš ročno:

```powershell
Invoke-WebRequest `
  -Method Post `
  -Uri "http://127.0.0.1:5100/demo-eventhub/europe-west1/sendEventReminders"
```

Za viden rezultat naj ima testni dogodek datum v naslednjih 24 urah in vsaj eno
potrjeno prijavo.

## Avtomatski testi

```powershell
cd functions
npm.cmd run check
```

Testi preverijo validacijo dogodkov in priponk ter skupne HTTP pomožne funkcije.

## Uvedba v Firebase

1. Ustvari Firebase projekt in omogoči Authentication z načinom Email/Password,
   Firestore ter Storage.
2. V [.firebaserc](./.firebaserc) zamenjaj `demo-eventhub` z ID-jem svojega
   Firebase projekta.
3. V [public/config.js](./public/config.js) vnesi Firebase konfiguracijo svoje
   spletne aplikacije, nastavi produkcijski `functionsBase` in spremeni
   `useAuthEmulator` na `false`.
4. Prijavi se in uvedi projekt:

```powershell
npx.cmd firebase login
npm.cmd run deploy
```

Za uvedbo časovnih funkcij je lahko potreben Firebase Blaze paket. Lokalni
emulatorji delujejo brez plačljivega paketa.

## Struktura projekta

```text
.
|-- firebase.json
|-- firestore.rules
|-- storage.rules
|-- functions/
|   |-- src/index.js
|   |-- src/lib/
|   `-- test/
|-- public/
|   |-- index.html
|   |-- app.js
|   |-- config.js
|   `-- styles.css
|-- postman/
`-- scripts/demo.ps1
```
