# App bauen und auf die Handys bringen

Die Mitarbeiter-App liegt im Ordner `app/` und ist mit Flutter geschrieben: ein Code für iPhone und Android.

## Einmalig: Werkzeuge installieren (auf einem Mac)

1. **Xcode** aus dem App Store (für iPhone), danach einmal öffnen und die Zusatzkomponenten installieren.
2. **Android Studio** von developer.android.com (für Android), beim ersten Start das Android SDK installieren lassen.
3. **Flutter**: Anleitung unter https://docs.flutter.dev/get-started/install/macos, Version 3.50 oder neuer.
4. Prüfen: `flutter doctor` im Terminal, alles sollte grün sein.

## Android

Am einfachsten ohne Play Store, als APK-Datei:

```bash
cd ~/Zeiterfassung/app
flutter build apk --release
```

Die Datei liegt dann unter `app/build/app/outputs/flutter-apk/app-release.apk`. Per E-Mail, Messenger oder USB auf das Handy bringen und öffnen. Android fragt einmalig, ob Apps aus dieser Quelle installiert werden dürfen.

Für den Dauerbetrieb solltest du die App mit einem eigenen Schlüssel signieren, damit spätere Updates sich über die alte Version installieren lassen. Anleitung: https://docs.flutter.dev/deployment/android#sign-the-app

Alternative: Google Play als „interner Test“ (Entwicklerkonto 25 $ einmalig).

## iPhone

Apple lässt Apps nur über eigene Wege auf iPhones. Für eine Praxis gibt es drei Möglichkeiten:

| Weg | Kosten | Geeignet für |
|---|---|---|
| **TestFlight** | Apple Developer Program, 99 € pro Jahr | Start und Dauerbetrieb bis 100 Tester. Builds laufen 90 Tage, dann ein neues Build hochladen. |
| **App Store, „nicht gelistet“** | 99 € pro Jahr | Dauerbetrieb, App ist nur per Link auffindbar. Braucht eine kurze Prüfung durch Apple. |
| **Direkt per Kabel aus Xcode** | kostenlos mit Apple-ID | Nur zum Ausprobieren, die App läuft dann 7 Tage. |

Ablauf für TestFlight:

1. Im Apple Developer Program anmelden (developer.apple.com, als Praxis oder Person).
2. `app/ios/Runner.xcworkspace` in Xcode öffnen.
3. Unter „Signing & Capabilities“ dein Team wählen. Die Bundle-ID `de.praxis.zeiterfassung` ggf. durch eine eigene ersetzen (z.B. `de.praxis-beispiel.zeiterfassung`).
4. Prüfen, dass die Fähigkeit **„Near Field Communication Tag Reading“** aktiv ist (ist vorbereitet).
5. Product → Archive → „Distribute App“ → TestFlight.
6. In App Store Connect die Mitarbeiter per E-Mail als Tester einladen. Sie installieren die App „TestFlight“ und darüber die Zeiterfassung.

Hinweis: NFC-Lesen geht ab iPhone 7, das Hintergrund-Lesen für die Kurzbefehl-Automation ab iPhone XS.

## Was die App braucht

- Die **Server-Adresse** (IP des Mac mini) gibt jeder beim ersten Start ein.
- **Mitteilungen** für die Erinnerung „Noch eingestempelt?“. Die App fragt beim ersten Einstempeln danach. Die Erinnerung wird auf dem Handy selbst geplant, es ist kein Push-Dienst (Firebase/Apple) nötig.
- Die App spricht im Praxis-WLAN unverschlüsselt per HTTP mit dem Server. Das WLAN selbst ist per WPA2/WPA3 verschlüsselt. Wer zusätzlich HTTPS möchte, kann z.B. mit Tailscale (`tailscale serve`) ein Zertifikat bekommen und dann die `https://…ts.net`-Adresse eintragen.

## Für Entwickler

```bash
cd app
flutter pub get
flutter analyze
flutter test
flutter run            # mit angeschlossenem Handy
```

Wichtige Dateien:

| Datei | Inhalt |
|---|---|
| `lib/api.dart` | Verbindung zum Server, alle Aufrufe |
| `lib/nfc.dart` | NFC-Tag lesen und den Tag-Code erkennen |
| `lib/screens/stempeln_screen.dart` | Startseite mit Stempeln und Übersicht |
| `lib/screens/stempel_knopf.dart` | Runder Stempel-Knopf mit Praxislogo |
| `assets/logo.png` | Platzhalter-Logo, falls im Admin keins hochgeladen ist (einfach ersetzen) |
| `lib/screens/konto_screen.dart` | Stundenkonto pro Monat |
| `lib/screens/abwesenheiten_screen.dart` | Urlaub, Krankmeldung, Team |
| `android/app/src/main/AndroidManifest.xml` | NFC-Berechtigung, Öffnen per Tag |
| `ios/Runner/Info.plist` | NFC-Text, Link-Schema `zeiterfassung://`, lokales Netzwerk |
