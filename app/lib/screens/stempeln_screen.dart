import 'dart:async';
import 'dart:io' show Platform;

import 'package:material_ui/material_ui.dart';

import 'package:shared_preferences/shared_preferences.dart';

import '../api.dart';
import '../erinnerung.dart';
import '../format.dart';
import '../nfc.dart';
import '../offline.dart';
import 'gemeinsam.dart';
import 'stempel_knopf.dart';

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
  bool _verbunden = true;
  _Rueckmeldung? _rueckmeldung;
  OfflineSpeicher? _offline;
  Timer? _timer;

  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    OfflineSpeicher.laden().then((o) {
      _offline = o;
      if (_status == null && o.letzterStatus != null && mounted) setState(() => _status = o.letzterStatus);
      laden();
    });
    // Offline gespeicherte Buchungen regelmäßig nachsenden, solange die App offen ist
    _timer = Timer.periodic(const Duration(seconds: 60), (_) {
      if ((_offline?.wartend.isNotEmpty ?? false)) laden();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> laden() async {
    final o = _offline;
    if (o != null && o.wartend.isNotEmpty) {
      final n = await o.senden(api);
      if (n > 0 && mounted) _zeigeHinweis('$n offline gespeicherte Buchung${n == 1 ? '' : 'en'} übertragen.');
    }
    try {
      final s = await api.status();
      await o?.statusMerken(s);
      if (mounted) {
        setState(() {
          _status = s;
          _fehler = null;
          _verbunden = true;
        });
      }
      unawaited(_antraegePruefen());
    } on ApiException catch (e) {
      if (e.code == 'abgemeldet') return widget.onAbgemeldet();
      if (!mounted) return;
      setState(() {
        _verbunden = e.code != 'offline';
        // Ohne Verbindung den zuletzt bekannten Stand zeigen statt einer Fehlermeldung
        _fehler = (e.code == 'offline' && _status != null) ? null : e.message;
      });
    }
    _erinnerungPlanen();
  }

  /// Plant die Erinnerung „Noch eingestempelt?“ passend zum aktuellen Stand.
  void _erinnerungPlanen() {
    unawaited(Erinnerungen.ausstempelnPlanen(status: _aktuellerStatus, serverStatus: _status, wartend: _offline?.wartend ?? []));
  }

  /// Meldet, wenn ein Antrag seit dem letzten Öffnen genehmigt oder abgelehnt wurde.
  Future<void> _antraegePruefen() async {
    try {
      final r = await Future.wait([api.meineAbwesenheiten(), api.meineKorrekturen()]);
      final meldungen = await Erinnerungen.antraegePruefen(await SharedPreferences.getInstance(), r[0], r[1]);
      if (meldungen.isNotEmpty) _zeigeHinweis(meldungen.join('\n'));
    } catch (_) {}
  }

  /// Status inklusive der noch nicht übertragenen Offline-Buchungen.
  String get _aktuellerStatus {
    // Ein gespeicherter Stand von gestern zählt nicht mehr
    final vonHeute = (_status?['heute']?['datum'] as String?) == isoDatum(DateTime.now());
    final server = vonHeute ? ((_status?['heute']?['status'] as String?) ?? 'aus') : 'aus';
    final wartend = _offline?.wartend ?? [];
    return statusNach(server, wartend.map((b) => b.aktion));
  }

  void _zeigeHinweis(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating));
  }

  /// Ohne Verbindung: Buchung auf dem Handy speichern und später senden.
  Future<void> _offlineSpeichern({required String aktion, String? tag, String? kommentar}) async {
    final o = _offline ?? await OfflineSpeicher.laden();
    _offline = o;
    final echteAktion = aktion == 'auto' ? autoAktion(_aktuellerStatus) : aktion;
    final b = await o.hinzufuegen(aktion: echteAktion, tag: tag, kommentar: kommentar);
    final uhr = '${b.zeitpunkt.hour.toString().padLeft(2, '0')}:${b.zeitpunkt.minute.toString().padLeft(2, '0')}';
    const texte = {'kommen': 'Kommen', 'gehen': 'Gehen', 'pause_start': 'Pause Start', 'pause_ende': 'Pause Ende'};
    if (mounted) {
      setState(() {
        _verbunden = false;
        _rueckmeldung = _Rueckmeldung(echteAktion, '${texte[echteAktion]} offline gespeichert', uhr);
      });
    }
    if (echteAktion == 'kommen') unawaited(Erinnerungen.erlaubnisAnfragen());
    _erinnerungPlanen();
  }

  /// Wird vom NFC-Link (Android-Tag, iPhone-Kurzbefehl) aufgerufen.
  Future<void> mitTagStempeln(String code) => _waehlenUndStempeln(tag: code);

  /// Logo, NFC-Tag oder Kurzbefehl: Kommen sofort; während der Arbeit klar wählen
  /// zwischen Pause und Feierabend, damit niemand versehentlich ausstempelt.
  Future<void> _waehlenUndStempeln({String? tag}) async {
    if (_laeuft) return;
    final status = _aktuellerStatus;
    if (status == 'aus') return _stempeln(aktion: 'kommen', tag: tag);
    final aktion = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => _AuswahlSheet(status: status),
    );
    if (aktion == null || !mounted) return;
    if (aktion == 'gehen') {
      final heute = _status?['heute'] as Map<String, dynamic>?;
      final vonHeute = (heute?['datum'] as String?) == isoDatum(DateTime.now());
      if (vonHeute && fruehFeierabend(heute)) {
        final ist = (heute!['ist'] as num).toInt();
        final soll = (heute['soll'] as num).toInt();
        final ok = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Wirklich Feierabend?'),
            content: Text('Du hast heute erst ${stunden(ist)} von ${stunden(soll)} Stunden gearbeitet. '
                'Wenn du nur kurz weg bist, nimm lieber „Pause“.'),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Zurück')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Ja, Feierabend')),
            ],
          ),
        );
        if (ok != true || !mounted) return;
      }
    }
    await _stempeln(aktion: aktion, tag: tag);
  }

  Future<void> _nfcLesen() async {
    final r = await tagLesen();
    if (r.code != null) {
      await _waehlenUndStempeln(tag: r.code);
    } else if (r.fehler != null) {
      _zeigeFehler(r.fehler!);
    }
  }

  Future<void> _stempeln({String aktion = 'auto', String? tag, String? kommentar}) async {
    if (_laeuft) return;
    setState(() => _laeuft = true);
    try {
      // Erst ältere Offline-Buchungen senden, damit die Reihenfolge stimmt
      final o = _offline;
      if (o != null && o.wartend.isNotEmpty) {
        await o.senden(api);
        if (o.wartend.isNotEmpty) {
          await _offlineSpeichern(aktion: aktion, tag: tag, kommentar: kommentar);
          return;
        }
      }
      final r = await api.stempeln(aktion: aktion, tag: tag, kommentar: kommentar);
      setState(() => _rueckmeldung = _Rueckmeldung(r['typ'] as String, r['text'] as String, r['uhrzeit'] as String));
      if (r['typ'] == 'kommen') unawaited(Erinnerungen.erlaubnisAnfragen());
      await laden();
    } on ApiException catch (e) {
      if (e.code == 'abgemeldet') return widget.onAbgemeldet();
      if (e.code == 'offline') {
        await _offlineSpeichern(aktion: aktion, tag: tag, kommentar: kommentar);
        return;
      }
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

  void _zeigeFehler(String text) => _zeigeHinweis(text);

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
            ..._offlineHinweise(t),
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

  List<Widget> _offlineHinweise(ThemeData t) {
    final o = _offline;
    if (o == null) return [];
    final wartend = o.wartend;
    final fehler = o.fehlgeschlagen;
    return [
      if (wartend.isNotEmpty || !_verbunden)
        Card(
          elevation: 0,
          color: const Color(0xFFE6F4F8),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(children: [
                  const Icon(Icons.cloud_off, color: Color(0xFF00708A)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      wartend.isEmpty
                          ? 'Keine Verbindung zum Praxis-Server. Du kannst trotzdem stempeln, die Buchung wird gespeichert und später übertragen.'
                          : '${wartend.length} Buchung${wartend.length == 1 ? '' : 'en'} offline gespeichert. Sie werden übertragen, sobald das Handy wieder im Praxis-WLAN ist.',
                      style: const TextStyle(color: Color(0xFF00506A)),
                    ),
                  ),
                ]),
                if (wartend.isNotEmpty)
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(onPressed: _laeuft ? null : laden, child: const Text('Jetzt senden')),
                  ),
              ],
            ),
          ),
        ),
      if (fehler.isNotEmpty)
        Card(
          elevation: 0,
          color: t.colorScheme.errorContainer,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Diese Offline-Buchungen hat der Server nicht angenommen:', style: TextStyle(color: t.colorScheme.onErrorContainer, fontWeight: FontWeight.w600)),
                for (final f in fehler)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      '${datumDE(isoDatum(f.buchung.zeitpunkt))} ${f.buchung.zeitpunkt.hour.toString().padLeft(2, '0')}:${f.buchung.zeitpunkt.minute.toString().padLeft(2, '0')} '
                      '${buchungsTypen[f.buchung.aktion] ?? f.buchung.aktion}: ${f.grund}',
                      style: TextStyle(color: t.colorScheme.onErrorContainer),
                    ),
                  ),
                Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                  TextButton(onPressed: _korrekturAntrag, child: const Text('Korrektur beantragen')),
                  TextButton(
                    onPressed: () async {
                      await o.fehlerVerwerfen();
                      setState(() {});
                    },
                    child: const Text('Ausblenden'),
                  ),
                ]),
              ],
            ),
          ),
        ),
    ];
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
    final logo = (_status?['logo'] as String?) ?? '';
    final mittel = OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(52));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(
          child: StempelKnopf(
            status: status,
            laeuft: _laeuft,
            logoUrl: logo.isEmpty ? null : '${api.serverUrl}$logo',
            onTap: () => _waehlenUndStempeln(),
          ),
        ),
        const SizedBox(height: 18),
        if (status == 'da')
          OutlinedButton.icon(
            style: mittel,
            onPressed: _laeuft ? null : () => _stempeln(aktion: 'pause_start'),
            icon: const Icon(Icons.coffee_outlined),
            label: const Text('Pause starten'),
          ),
        if (status == 'pause')
          FilledButton.tonalIcon(
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
            onPressed: _laeuft ? null : () => _stempeln(aktion: 'pause_ende'),
            icon: const Icon(Icons.play_arrow),
            label: const Text('Pause beenden'),
          ),
        if (status != 'aus') const SizedBox(height: 10),
        OutlinedButton.icon(
          style: mittel,
          onPressed: _laeuft ? null : _nfcLesen,
          icon: const Icon(Icons.nfc),
          label: Text(Platform.isIOS ? 'Mit NFC-Tag stempeln' : 'NFC-Tag lesen'),
        ),
        if (Platform.isAndroid)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              'Tipp: Einfach das entsperrte Handy an den Tag am Eingang halten.',
              textAlign: TextAlign.center,
              style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant),
            ),
          ),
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

/// Feierabend „zu früh“: mehr als eine Stunde vor dem Soll des Tages.
bool fruehFeierabend(Map<String, dynamic>? heute) {
  if (heute == null) return false;
  final soll = (heute['soll'] as num?) ?? 0;
  final ist = (heute['ist'] as num?) ?? 0;
  return soll > 0 && ist + 60 < soll;
}

class _AuswahlSheet extends StatelessWidget {
  const _AuswahlSheet({required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final gross = FilledButton.styleFrom(minimumSize: const Size.fromHeight(64), textStyle: t.textTheme.titleMedium);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(status == 'pause' ? 'Du bist in der Pause' : 'Du bist eingestempelt', style: t.textTheme.titleLarge, textAlign: TextAlign.center),
            const SizedBox(height: 16),
            if (status == 'da')
              FilledButton.tonalIcon(
                key: const Key('wahl_pause'),
                style: gross,
                onPressed: () => Navigator.pop(context, 'pause_start'),
                icon: const Icon(Icons.coffee_outlined),
                label: const Text('Pause'),
              ),
            if (status == 'pause')
              FilledButton.tonalIcon(
                key: const Key('wahl_pause_ende'),
                style: gross,
                onPressed: () => Navigator.pop(context, 'pause_ende'),
                icon: const Icon(Icons.play_arrow),
                label: const Text('Pause beenden'),
              ),
            const SizedBox(height: 12),
            FilledButton.icon(
              key: const Key('wahl_gehen'),
              style: gross,
              onPressed: () => Navigator.pop(context, 'gehen'),
              icon: const Icon(Icons.logout),
              label: const Text('Feierabend'),
            ),
            const SizedBox(height: 8),
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Abbrechen')),
          ],
        ),
      ),
    );
  }
}
