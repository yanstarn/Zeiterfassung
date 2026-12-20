import 'package:material_ui/material_ui.dart';

import '../api.dart';

class AnmeldenScreen extends StatefulWidget {
  const AnmeldenScreen({super.key, required this.api, required this.onAngemeldet});

  final Api api;
  final VoidCallback onAngemeldet;

  @override
  State<AnmeldenScreen> createState() => _AnmeldenScreenState();
}

class _AnmeldenScreenState extends State<AnmeldenScreen> {
  late final _server = TextEditingController(text: widget.api.serverUrl);
  late final _email = TextEditingController(text: widget.api.benutzer['email'] as String? ?? '');
  final _passwort = TextEditingController();
  bool _laeuft = false;
  String? _fehler;

  Future<void> _anmelden() async {
    if (_server.text.trim().isEmpty || _email.text.trim().isEmpty || _passwort.text.isEmpty) {
      setState(() => _fehler = 'Bitte alle Felder ausfüllen.');
      return;
    }
    setState(() {
      _laeuft = true;
      _fehler = null;
    });
    try {
      await widget.api.anmelden(_server.text, _email.text, _passwort.text);
      widget.onAngemeldet();
    } on ApiException catch (e) {
      setState(() => _fehler = e.message);
    } finally {
      if (mounted) setState(() => _laeuft = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Icon(Icons.schedule, size: 56, color: t.colorScheme.primary),
                    const SizedBox(height: 12),
                    Text('Zeiterfassung', textAlign: TextAlign.center, style: t.textTheme.headlineMedium),
                    const SizedBox(height: 6),
                    Text(
                      'Die Zugangsdaten bekommst du von der Praxisleitung.',
                      textAlign: TextAlign.center,
                      style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant),
                    ),
                    const SizedBox(height: 28),
                    TextField(
                      controller: _server,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      decoration: const InputDecoration(
                        labelText: 'Server-Adresse',
                        hintText: 'z.B. 192.168.178.10',
                        helperText: 'Steht auf dem Zettel von der Praxisleitung',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      autocorrect: false,
                      autofillHints: const [AutofillHints.username],
                      decoration: const InputDecoration(labelText: 'E-Mail', border: OutlineInputBorder()),
                    ),
                    const SizedBox(height: 14),
                    TextField(
                      controller: _passwort,
                      obscureText: true,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => _anmelden(),
                      decoration: const InputDecoration(labelText: 'Passwort', border: OutlineInputBorder()),
                    ),
                    if (_fehler != null) ...[
                      const SizedBox(height: 14),
                      Text(_fehler!, style: TextStyle(color: t.colorScheme.error)),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _laeuft ? null : _anmelden,
                      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                      child: _laeuft
                          ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))
                          : const Text('Anmelden'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
