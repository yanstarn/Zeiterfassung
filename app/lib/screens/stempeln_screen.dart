import 'dart:io' show Platform;

import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../format.dart';
import '../nfc.dart';
import 'gemeinsam.dart';

class StempelnScreen extends StatefulWidget {
  const StempelnScreen({super.key, required this.api, required this.onAbgemeldet});

  final Api api;
  final VoidCallback onAbgemeldet;

  @override
  State<StempelnScreen> createState() => StempelnScreenState();
}

class StempelnScreenState extends State<StempelnScreen> {
  Map<String, dynamic>? _status;
  String? _fehler;
  bool _laeuft = false;
  _Rueckmeldung? _rueckmeldung;

  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    laden();
  }

  Future<void> laden() async {
    try {
      final s = await api.status();
      if (mounted) {
        setState(() {
          _status = s;
          _fehler = null;
        });
      }
    } on ApiException catch (e) {
      if (e.code == 'abgemeldet') return widget.onAbgemeldet();
      if (mounted) setState(() => _fehler = e.message);
    }
  }

  String get _aktuellerStatus => (_status?['heute']?['status'] as String?) ?? 'aus';

  /// Wird vom NFC-Link (Android-Tag, iPhone-Kurzbefehl) aufgerufen.
  Future<void> mitTagStempeln(String code) => _stempeln(tag: code);

  Future<void> _nfcLesen() async {
    final r = await tagLesen();
    if (r.code != null) {
      await _stempeln(tag: r.code);
    } else if (r.fehler != null) {
      _zeigeFehler(r.fehler!);
    }
  }

  Future<void> _stempeln({String aktion = 'auto', String? tag, String? kommentar}) async {
    if (_laeuft) return;
    setState(() => _laeuft = true);
    try {
      final r = await api.stempeln(aktion: aktion, tag: tag, kommentar: kommentar);
      setState(() => _rueckmeldung = _Rueckmeldung(r['typ'] as String, r['text'] as String, r['uhrzeit'] as String));
      await laden();
    } on ApiException catch (e) {
      if (e.code == 'abgemeldet') return widget.onAbgemeldet();
      if (e.code == 'kommentar_noetig' && mounted) {
        final k = await textAbfragen(
          context,
          titel: 'Nicht im Praxis-WLAN',
          text: 'Du bist nicht im Praxis-WLAN. Bitte kurz begründen, warum du von hier stempelst (z.B. Hausbesuch, Fortbildung).',
          feld: 'Kommentar',
        );
        if (k != null && k.isNotEmpty) {
          setState(() => _laeuft = false);
          return _stempeln(aktion: aktion, tag: tag, kommentar: k);
        }
      } else {
        _zeigeFehler(e.message);
      }
    } finally {
      if (mounted) setState(() => _laeuft = false);
    }
  }

  void _zeigeFehler(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating));
  }

  Future<void> _korrekturAntrag() async {
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _KorrekturSheet(api: api),
    );
    if (ok == true) _zeigeFehler('Antrag gesendet. Die Praxisleitung prüft ihn.');
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = _status;
    return Scaffold(
      appBar: AppBar(title: Text((s?['praxisname'] as String?) ?? 'Zeiterfassung')),
      body: RefreshIndicator(
        onRefresh: laden,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 32),
          children: [
            if (_fehler != null) FehlerKarte(text: _fehler!, onNochmal: laden),
            if (s == null && _fehler == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
            if (s != null) ...[
              _statusKarte(t, s),
              const SizedBox(height: 16),
              _stempelKnoepfe(t),
              if (s['im_praxisnetz'] == false)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(
                    'Du bist nicht im Praxis-WLAN. Stempeln ohne NFC-Tag geht nur mit Kommentar.',
                    textAlign: TextAlign.center,
                    style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant),
                  ),
                ),
              const SizedBox(height: 20),
              _zusammenfassung(t, s),
              const SizedBox(height: 8),
              TextButton.icon(
                onPressed: _korrekturAntrag,
                icon: const Icon(Icons.edit_calendar_outlined),
                label: const Text('Stempeln vergessen? Korrektur beantragen'),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _statusKarte(ThemeData t, Map<String, dynamic> s) {
    final heute = s['heute'] as Map<String, dynamic>;
    final status = _aktuellerStatus;
    final farben = {
      'da': (t.colorScheme.primaryContainer, t.colorScheme.onPrimaryContainer, 'Eingestempelt'),
      'pause': (t.colorScheme.tertiaryContainer, t.colorScheme.onTertiaryContainer, 'In der Pause'),
      'aus': (t.colorScheme.surfaceContainerHighest, t.colorScheme.onSurfaceVariant, 'Nicht eingestempelt'),
    };
    final (bg, fg, text) = farben[status]!;
    final r = _rueckmeldung;
    final abw = heute['abwesenheit'] as Map?;
    String unter;
    if (abw != null) {
      unter = 'Heute: ${abwesenheitsarten[abw['art']] ?? abw['art']}';
    } else if (heute['feiertag'] != null) {
      unter = 'Heute ist ${heute['feiertag']}';
    } else if ((heute['beginn'] as String).isNotEmpty) {
      unter = 'Beginn ${heute['beginn']} Uhr · heute ${stunden(heute['ist'] as num)} von ${stunden(heute['soll'] as num)} h';
    } else if ((heute['soll'] as num) > 0) {
      unter = 'Soll heute ${stunden(heute['soll'] as num)} h';
    } else {
      unter = 'Heute ist laut Plan frei';
    }
    return Card(
      color: bg,
      elevation: 0,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          children: [
            Text(text, style: t.textTheme.headlineSmall?.copyWith(color: fg, fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            Text(unter, textAlign: TextAlign.center, style: t.textTheme.bodyMedium?.copyWith(color: fg)),
            if (r != null) ...[
              const SizedBox(height: 12),
              Chip(
                avatar: const Icon(Icons.check_circle, size: 18),
                label: Text('${r.text} um ${r.uhrzeit} Uhr'),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _stempelKnoepfe(ThemeData t) {
    final status = _aktuellerStatus;
    final gross = FilledButton.styleFrom(minimumSize: const Size.fromHeight(64), textStyle: t.textTheme.titleMedium);
    final mittel = OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52));
    final nfcText = Platform.isIOS ? 'NFC-Tag scannen' : 'NFC-Tag lesen';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FilledButton.icon(
          style: gross,
          onPressed: _laeuft ? null : _nfcLesen,
          icon: const Icon(Icons.nfc),
          label: Text(nfcText),
        ),
        if (Platform.isAndroid)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              'Tipp: Einfach das entsperrte Handy an den Tag halten, die App öffnet sich von selbst.',
              textAlign: TextAlign.center,
              style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant),
            ),
          ),
        const SizedBox(height: 16),
        Text('Ohne Tag stempeln', style: t.textTheme.labelLarge),
        const SizedBox(height: 8),
        if (status == 'aus')
          OutlinedButton.icon(
            style: mittel,
            onPressed: _laeuft ? null : () => _stempeln(aktion: 'kommen'),
            icon: const Icon(Icons.login),
            label: const Text('Kommen'),
          ),
        if (status == 'da')
          Row(children: [
            Expanded(
              child: OutlinedButton.icon(
                style: mittel,
                onPressed: _laeuft ? null : () => _stempeln(aktion: 'pause_start'),
                icon: const Icon(Icons.coffee_outlined),
                label: const Text('Pause'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: OutlinedButton.icon(
                style: mittel,
                onPressed: _laeuft ? null : () => _stempeln(aktion: 'gehen'),
                icon: const Icon(Icons.logout),
                label: const Text('Gehen'),
              ),
            ),
          ]),
        if (status == 'pause')
          Row(children: [
            Expanded(
              child: OutlinedButton.icon(
                style: mittel,
                onPressed: _laeuft ? null : () => _stempeln(aktion: 'pause_ende'),
                icon: const Icon(Icons.play_arrow),
                label: const Text('Pause beenden'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: OutlinedButton.icon(
                style: mittel,
                onPressed: _laeuft ? null : () => _stempeln(aktion: 'gehen'),
                icon: const Icon(Icons.logout),
                label: const Text('Gehen'),
              ),
            ),
          ]),
      ],
    );
  }

  Widget _zusammenfassung(ThemeData t, Map<String, dynamic> s) {
    final woche = s['woche'] as Map<String, dynamic>;
    final monat = s['monat'] as Map<String, dynamic>;
    final urlaub = s['urlaub'] as Map<String, dynamic>;
    final saldo = s['saldoGesamt'] as num;
    return Column(
      children: [
        Row(children: [
          Expanded(child: Kennzahl(titel: 'Diese Woche', wert: '${stunden(woche['ist'] as num)} h', unter: 'von ${stunden(woche['sollGanzeWoche'] as num)} h')),
          const SizedBox(width: 10),
          Expanded(child: Kennzahl(titel: 'Dieser Monat', wert: stunden(monat['saldo'] as num, vorzeichen: true), unter: 'Saldo bis heute', farbeNachWert: monat['saldo'] as num)),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          Expanded(child: Kennzahl(titel: 'Stundenkonto', wert: '${stunden(saldo, vorzeichen: true)} h', unter: 'Überstunden gesamt', farbeNachWert: saldo)),
          const SizedBox(width: 10),
          Expanded(child: Kennzahl(titel: 'Resturlaub', wert: '${tage(urlaub['rest'] as num)} Tage', unter: urlaub['beantragt'] != 0 ? '${tage(urlaub['beantragt'] as num)} beantragt' : 'für ${urlaub['jahr']}')),
        ]),
      ],
    );
  }
}

class _Rueckmeldung {
  _Rueckmeldung(this.typ, this.text, this.uhrzeit);
  final String typ;
  final String text;
  final String uhrzeit;
}

class _KorrekturSheet extends StatefulWidget {
  const _KorrekturSheet({required this.api});
  final Api api;

  @override
  State<_KorrekturSheet> createState() => _KorrekturSheetState();
}

class _KorrekturSheetState extends State<_KorrekturSheet> {
  DateTime _datum = DateTime.now();
  TimeOfDay _zeit = const TimeOfDay(hour: 8, minute: 0);
  String _typ = 'kommen';
  final _grund = TextEditingController();
  String? _fehler;
  bool _laeuft = false;

  Future<void> _senden() async {
    if (_grund.text.trim().isEmpty) {
      setState(() => _fehler = 'Bitte einen Grund angeben.');
      return;
    }
    setState(() => _laeuft = true);
    try {
      await widget.api.korrekturBeantragen(
        datum: isoDatum(_datum),
        uhrzeit: '${_zeit.hour.toString().padLeft(2, '0')}:${_zeit.minute.toString().padLeft(2, '0')}',
        typ: _typ,
        grund: _grund.text.trim(),
      );
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      setState(() => _fehler = e.message);
    } finally {
      if (mounted) setState(() => _laeuft = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.of(context).viewInsets.bottom + 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Korrektur beantragen', style: t.textTheme.titleLarge),
          const SizedBox(height: 4),
          Text('Für vergessenes Stempeln. Die Praxisleitung bestätigt den Eintrag.', style: t.textTheme.bodySmall),
          const SizedBox(height: 16),
          Row(children: [
            Expanded(
              child: OutlinedButton.icon(
                icon: const Icon(Icons.calendar_today, size: 18),
                label: Text(datumDE(isoDatum(_datum))),
                onPressed: () async {
                  final d = await showDatePicker(
                    context: context,
                    initialDate: _datum,
                    firstDate: DateTime.now().subtract(const Duration(days: 60)),
                    lastDate: DateTime.now(),
                  );
                  if (d != null) setState(() => _datum = d);
                },
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: OutlinedButton.icon(
                icon: const Icon(Icons.access_time, size: 18),
                label: Text(_zeit.format(context)),
                onPressed: () async {
                  final z = await showTimePicker(context: context, initialTime: _zeit);
                  if (z != null) setState(() => _zeit = z);
                },
              ),
            ),
          ]),
          const SizedBox(height: 12),
          SegmentedButton<String>(
            segments: buchungsTypen.entries.map((e) => ButtonSegment(value: e.key, label: Text(e.value, style: const TextStyle(fontSize: 12)))).toList(),
            selected: {_typ},
            showSelectedIcon: false,
            onSelectionChanged: (s) => setState(() => _typ = s.first),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _grund,
            decoration: const InputDecoration(labelText: 'Grund', hintText: 'z.B. Handy vergessen', border: OutlineInputBorder()),
          ),
          if (_fehler != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_fehler!, style: TextStyle(color: t.colorScheme.error))),
          const SizedBox(height: 16),
          FilledButton(onPressed: _laeuft ? null : _senden, child: const Text('Antrag senden')),
        ],
      ),
    );
  }
}
