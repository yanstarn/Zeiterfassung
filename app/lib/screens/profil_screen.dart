import 'dart:io' show Platform;

import 'package:material_ui/material_ui.dart';

import '../api.dart';

class ProfilScreen extends StatelessWidget {
  const ProfilScreen({super.key, required this.api, required this.onAbgemeldet});

  final Api api;
  final VoidCallback onAbgemeldet;

  Future<void> _passwort(BuildContext context) async {
    final alt = TextEditingController();
    final neu = TextEditingController();
    String? fehler;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('Passwort ändern'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: alt, obscureText: true, decoration: const InputDecoration(labelText: 'Bisheriges Passwort')),
              TextField(controller: neu, obscureText: true, decoration: const InputDecoration(labelText: 'Neues Passwort (mind. 8 Zeichen)')),
              if (fehler != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(fehler!, style: const TextStyle(color: Colors.red))),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Abbrechen')),
            FilledButton(
              onPressed: () async {
                if (neu.text.length < 8) {
                  setState(() => fehler = 'Mindestens 8 Zeichen.');
                  return;
                }
                try {
                  await api.passwortAendern(alt.text, neu.text);
                  if (ctx.mounted) Navigator.pop(ctx);
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Passwort geändert.')));
                  }
                } on ApiException catch (e) {
                  setState(() => fehler = e.message);
                }
              },
              child: const Text('Speichern'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _pin(BuildContext context) async {
    final pin = TextEditingController();
    String? fehler;
    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setState) => AlertDialog(
          title: const Text('PIN fürs Empfangs-Tablet'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Mit der PIN stempelst du am Tablet am Empfang, z.B. wenn dein Handy leer ist.'),
              TextField(
                controller: pin,
                obscureText: true,
                keyboardType: TextInputType.number,
                maxLength: 6,
                decoration: const InputDecoration(labelText: 'Neue PIN (4 bis 6 Ziffern)'),
              ),
              if (fehler != null) Text(fehler!, style: const TextStyle(color: Colors.red)),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Abbrechen')),
            FilledButton(
              onPressed: () async {
                if (!RegExp(r'^\d{4,6}$').hasMatch(pin.text)) {
                  setState(() => fehler = 'Bitte 4 bis 6 Ziffern eingeben.');
                  return;
                }
                try {
                  await api.pinSetzen(pin.text);
                  if (ctx.mounted) Navigator.pop(ctx);
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('PIN gespeichert.')));
                  }
                } on ApiException catch (e) {
                  setState(() => fehler = e.message);
                }
              },
              child: const Text('Speichern'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final b = api.benutzer;
    return Scaffold(
      appBar: AppBar(title: const Text('Profil')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          ListTile(
            leading: CircleAvatar(child: Text(((b['name'] as String?) ?? '?').characters.firstOrNull ?? '?')),
            title: Text((b['name'] as String?) ?? ''),
            subtitle: Text((b['email'] as String?) ?? ''),
          ),
          const Divider(),
          ListTile(leading: const Icon(Icons.dns_outlined), title: const Text('Server'), subtitle: Text(api.serverUrl)),
          ListTile(leading: const Icon(Icons.password), title: const Text('Passwort ändern'), onTap: () => _passwort(context)),
          ListTile(
            leading: const Icon(Icons.dialpad),
            title: const Text('PIN fürs Empfangs-Tablet'),
            subtitle: const Text('Zum Stempeln am Tablet ohne Handy'),
            onTap: () => _pin(context),
          ),
          if (Platform.isIOS)
            ExpansionTile(
              leading: const Icon(Icons.bolt_outlined),
              title: const Text('Schneller stempeln mit Kurzbefehl'),
              childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              expandedCrossAxisAlignment: CrossAxisAlignment.start,
              children: const [
                Text(
                  'So stempelst du, ohne die App zu öffnen:\n\n'
                  '1. App „Kurzbefehle“ öffnen → Automation → Neue Automation → NFC.\n'
                  '2. „Scannen“ tippen und das iPhone an den Praxis-Tag halten, Namen „Praxis“ vergeben.\n'
                  '3. „Sofort ausführen“ wählen und „Bei Ausführung benachrichtigen“ ausschalten.\n'
                  '4. Aktion „URL öffnen“ hinzufügen. Als URL den Text vom Tag eintragen, '
                  'z.B. zeiterfassung://stempeln?tag=… (steht im Admin unter Einstellungen → NFC-Tags).\n'
                  '5. Fertig. Ab jetzt reicht: iPhone entsperren und an den Tag halten.',
                ),
              ],
            ),
          ListTile(
            leading: const Icon(Icons.privacy_tip_outlined),
            title: const Text('Datenschutz'),
            subtitle: const Text('Die App speichert nur deine Stempelzeiten und Abwesenheiten auf dem Server der Praxis. Kein GPS, keine Standortdaten.'),
            isThreeLine: true,
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            onPressed: () async {
              await api.abmelden();
              onAbgemeldet();
            },
            icon: Icon(Icons.logout, color: t.colorScheme.error),
            label: Text('Abmelden', style: TextStyle(color: t.colorScheme.error)),
          ),
        ],
      ),
    );
  }
}
