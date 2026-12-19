import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../format.dart';
import 'gemeinsam.dart';

/// Stundenkonto: Monatsübersicht mit Tageszeilen.
class KontoScreen extends StatefulWidget {
  const KontoScreen({super.key, required this.api, required this.onAbgemeldet});

  final Api api;
  final VoidCallback onAbgemeldet;

  @override
  State<KontoScreen> createState() => _KontoScreenState();
}

class _KontoScreenState extends State<KontoScreen> {
  String _monat = isoMonat(DateTime.now());
  Map<String, dynamic>? _daten;
  String? _fehler;

  @override
  void initState() {
    super.initState();
    _laden();
  }

  Future<void> _laden() async {
    try {
      final d = await widget.api.konto(_monat);
      if (mounted) {
        setState(() {
          _daten = d;
          _fehler = null;
        });
      }
    } on ApiException catch (e) {
      if (e.code == 'abgemeldet') return widget.onAbgemeldet();
      if (mounted) setState(() => _fehler = e.message);
    }
  }

  void _wechsel(int n) {
    final p = _monat.split('-').map(int.parse).toList();
    setState(() {
      _monat = isoMonat(DateTime(p[0], p[1] + n, 1));
      _daten = null;
    });
    _laden();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final d = _daten;
    final istAktuell = _monat == isoMonat(DateTime.now());
    return Scaffold(
      appBar: AppBar(title: const Text('Stundenkonto')),
      body: RefreshIndicator(
        onRefresh: _laden,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 24),
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                IconButton(onPressed: () => _wechsel(-1), icon: const Icon(Icons.chevron_left)),
                Text(monatName(_monat), style: t.textTheme.titleMedium),
                IconButton(onPressed: istAktuell ? null : () => _wechsel(1), icon: const Icon(Icons.chevron_right)),
              ],
            ),
            if (_fehler != null) FehlerKarte(text: _fehler!, onNochmal: _laden),
            if (d == null && _fehler == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
            if (d != null) ...[
              Row(children: [
                Expanded(child: Kennzahl(titel: 'Soll', wert: stunden(d['summe']['soll'] as num))),
                const SizedBox(width: 8),
                Expanded(child: Kennzahl(titel: 'Ist', wert: stunden((d['summe']['ist'] as num) + (d['summe']['gutschrift'] as num)))),
                const SizedBox(width: 8),
                Expanded(
                  child: Kennzahl(
                    titel: 'Saldo',
                    wert: stunden(d['summe']['gesamt'] as num, vorzeichen: true),
                    farbeNachWert: d['summe']['gesamt'] as num,
                  ),
                ),
              ]),
              const SizedBox(height: 6),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                child: Text(
                  'Übertrag Vormonat ${stunden(d['saldoVorher'] as num, vorzeichen: true)} h · Stundenkonto gesamt ${stunden(d['saldoGesamt'] as num, vorzeichen: true)} h',
                  style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant),
                ),
              ),
              const SizedBox(height: 8),
              ...(d['tage'] as List).reversed.where((tag) => tag['zukunft'] != true).map((tag) => _TagZeile(tag: tag as Map<String, dynamic>)),
              for (final s in (d['saldobuchungen'] as List))
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.account_balance_wallet_outlined),
                  title: Text('${datumDE(s['datum'] as String)} · ${{'startsaldo': 'Startsaldo', 'auszahlung': 'Auszahlung', 'korrektur': 'Korrektur'}[s['art']]}'),
                  subtitle: (s['grund'] as String).isNotEmpty ? Text(s['grund'] as String) : null,
                  trailing: Text(stunden(s['minuten'] as num, vorzeichen: true)),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _TagZeile extends StatelessWidget {
  const _TagZeile({required this.tag});

  final Map<String, dynamic> tag;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final saldo = tag['saldo'] as num;
    final soll = tag['soll'] as num;
    final ist = (tag['ist'] as num) + (tag['gutschrift'] as num);
    final abw = tag['abwesenheit'] as Map?;
    final hinweise = (tag['hinweise'] as List).cast<String>();
    final frei = soll == 0 && ist == 0 && abw == null;
    final zeilen = <String>[];
    if ((tag['beginn'] as String).isNotEmpty) {
      zeilen.add('${tag['beginn']}–${(tag['ende'] as String).isEmpty ? (tag['offen'] == true ? 'jetzt' : '?') : tag['ende']}'
          '${(tag['pause'] as num) > 0 ? ' · Pause ${stunden(tag['pause'] as num)}' : ''}');
    }
    if (tag['feiertag'] != null) zeilen.add(tag['feiertag'] as String);
    if (tag['freierTag'] != null) zeilen.add(tag['freierTag'] as String);
    return Card(
      elevation: 0,
      color: frei ? Colors.transparent : t.colorScheme.surfaceContainerLow,
      margin: const EdgeInsets.symmetric(vertical: 3),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 58,
              child: Text('${tag['wochentag']}\n${datumKurz(tag['datum'] as String)}',
                  style: t.textTheme.bodyMedium?.copyWith(color: frei ? t.colorScheme.onSurfaceVariant : null)),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (zeilen.isNotEmpty) Text(zeilen.join(' · ')),
                  if (zeilen.isEmpty && !frei && abw == null) Text('keine Buchung', style: TextStyle(color: t.colorScheme.onSurfaceVariant)),
                  if (frei && zeilen.isEmpty) Text('frei', style: TextStyle(color: t.colorScheme.onSurfaceVariant)),
                  if (abw != null || hinweise.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Wrap(spacing: 6, runSpacing: 4, children: [
                        if (abw != null) Pille('${abwesenheitsarten[abw['art']] ?? abw['art']}${abw['halbtag'] == true ? ' ½' : ''}', farbe: t.colorScheme.tertiary),
                        for (final h in hinweise) Pille(hinweisTexte[h] ?? h, farbe: Colors.orange.shade800),
                      ]),
                    ),
                ],
              ),
            ),
            if (!frei)
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text('${stunden(ist)} / ${stunden(soll)}', style: t.textTheme.bodySmall),
                  Text(
                    saldo == 0 ? '±0:00' : stunden(saldo, vorzeichen: true),
                    style: t.textTheme.titleSmall?.copyWith(
                      color: saldo > 0 ? t.colorScheme.primary : (saldo < 0 ? t.colorScheme.error : null),
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
