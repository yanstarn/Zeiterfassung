import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../format.dart';
import 'gemeinsam.dart';

/// Urlaub, Krankmeldung und Team-Kalender.
class AbwesenheitenScreen extends StatefulWidget {
  const AbwesenheitenScreen({super.key, required this.api, required this.onAbgemeldet});

  final Api api;
  final VoidCallback onAbgemeldet;

  @override
  State<AbwesenheitenScreen> createState() => _AbwesenheitenScreenState();
}

class _AbwesenheitenScreenState extends State<AbwesenheitenScreen> {
  Map<String, dynamic>? _urlaub;
  List<dynamic> _eigene = [];
  List<dynamic> _team = [];
  String? _fehler;
  bool _geladen = false;

  @override
  void initState() {
    super.initState();
    _laden();
  }

  Future<void> _laden() async {
    try {
      final heute = DateTime.now();
      final ergebnisse = await Future.wait([
        widget.api.urlaub(heute.year),
        widget.api.meineAbwesenheiten(),
        widget.api.team(isoDatum(heute), isoDatum(heute.add(const Duration(days: 45)))),
      ]);
      if (!mounted) return;
      setState(() {
        _urlaub = ergebnisse[0] as Map<String, dynamic>;
        _eigene = ergebnisse[1] as List<dynamic>;
        final ich = widget.api.benutzer['id'];
        _team = (ergebnisse[2] as List<dynamic>).where((a) => a['mitarbeiter'] != ich).toList();
        _fehler = null;
        _geladen = true;
      });
    } on ApiException catch (e) {
      if (e.code == 'abgemeldet') return widget.onAbgemeldet();
      if (mounted) setState(() => _fehler = e.message);
    }
  }

  Future<void> _neu(String modus) async {
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _AntragSheet(api: widget.api, modus: modus),
    );
    if (ok == true) {
      await _laden();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(modus == 'urlaub' ? 'Urlaubsantrag gesendet.' : 'Krankmeldung gesendet. Gute Besserung!'),
          behavior: SnackBarBehavior.floating,
        ));
      }
    }
  }

  Future<void> _zurueckziehen(Map a) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Antrag zurückziehen?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Nein')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Zurückziehen')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.api.abwesenheitZurueckziehen(a['id'] as String);
      await _laden();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final u = _urlaub;
    return Scaffold(
      appBar: AppBar(title: const Text('Abwesenheiten')),
      floatingActionButton: _geladen
          ? Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                FloatingActionButton.extended(
                  heroTag: 'krank',
                  onPressed: () => _neu('krank'),
                  backgroundColor: t.colorScheme.errorContainer,
                  foregroundColor: t.colorScheme.onErrorContainer,
                  icon: const Icon(Icons.sick_outlined),
                  label: const Text('Krank melden'),
                ),
                const SizedBox(height: 10),
                FloatingActionButton.extended(
                  heroTag: 'urlaub',
                  onPressed: () => _neu('urlaub'),
                  icon: const Icon(Icons.beach_access),
                  label: const Text('Urlaub beantragen'),
                ),
              ],
            )
          : null,
      body: RefreshIndicator(
        onRefresh: _laden,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 160),
          children: [
            if (_fehler != null) FehlerKarte(text: _fehler!, onNochmal: _laden),
            if (!_geladen && _fehler == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
            if (u != null) ...[
              Row(children: [
                Expanded(child: Kennzahl(titel: 'Resturlaub ${u['jahr']}', wert: '${tage(u['rest'] as num)} Tage', unter: 'Anspruch ${tage(u['anspruch'] as num)}')),
                const SizedBox(width: 10),
                Expanded(
                  child: Kennzahl(
                    titel: 'Genommen',
                    wert: '${tage(u['genommen'] as num)} Tage',
                    unter: (u['beantragt'] as num) > 0 ? '${tage(u['beantragt'] as num)} beantragt' : null,
                  ),
                ),
              ]),
              if ((u['uebertrag'] as num) > 0)
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
                  child: Text(
                    'Darin ${tage(u['uebertrag'] as num)} Tage aus dem Vorjahr, bitte bis ${datumDE(u['uebertragVerfaelltAm'] as String?)} nehmen.',
                    style: t.textTheme.bodySmall,
                  ),
                ),
              const SizedBox(height: 18),
              Text('Meine Einträge', style: t.textTheme.titleMedium),
              if (_eigene.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Noch keine Einträge.')),
              for (final a in _eigene) _eintrag(context, a as Map<String, dynamic>),
              const SizedBox(height: 18),
              Text('Wer ist weg (nächste 6 Wochen)', style: t.textTheme.titleMedium),
              if (_team.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Niemand.')),
              for (final a in _team)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  leading: const Icon(Icons.event_busy_outlined),
                  title: Text(a['name'] as String),
                  subtitle: Text('${datumDE(a['von'] as String)}${a['bis'] != a['von'] ? ' – ${datumDE(a['bis'] as String)}' : ''}'),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _eintrag(BuildContext context, Map<String, dynamic> a) {
    final von = (a['von'] as String).substring(0, 10);
    final bis = (a['bis'] as String).substring(0, 10);
    final status = a['status'] as String;
    final antwort = (a['antwort'] as String?) ?? '';
    return Card(
      elevation: 0,
      color: Theme.of(context).colorScheme.surfaceContainerLow,
      child: ListTile(
        title: Text('${abwesenheitsarten[a['art']] ?? a['art']}${a['halbtag'] == true ? ' (halber Tag)' : ''}'),
        subtitle: Text('${datumDE(von)}${bis != von ? ' – ${datumDE(bis)}' : ''}${antwort.isNotEmpty ? '\n„$antwort“' : ''}'),
        isThreeLine: antwort.isNotEmpty,
        trailing: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Pille(statusTexte[status] ?? status, farbe: statusFarbe(context, status)),
            if (status == 'beantragt')
              InkWell(
                onTap: () => _zurueckziehen(a),
                child: const Padding(padding: EdgeInsets.only(top: 4), child: Text('zurückziehen', style: TextStyle(fontSize: 12))),
              ),
          ],
        ),
      ),
    );
  }
}

class _AntragSheet extends StatefulWidget {
  const _AntragSheet({required this.api, required this.modus});

  final Api api;

  /// "urlaub" oder "krank"
  final String modus;

  @override
  State<_AntragSheet> createState() => _AntragSheetState();
}

class _AntragSheetState extends State<_AntragSheet> {
  late DateTimeRange _zeitraum;
  late String _art = widget.modus == 'krank' ? 'krank' : 'urlaub';
  bool _halbtag = false;
  final _kommentar = TextEditingController();
  double? _tage;
  String? _fehler;
  List<Map<String, dynamic>> _kollegen = [];
  String? _vertretung;
  bool _laeuft = false;

  @override
  void initState() {
    super.initState();
    final heute = DateTime.now();
    final h = DateTime(heute.year, heute.month, heute.day);
    _zeitraum = DateTimeRange(start: h, end: h);
    _tageBerechnen();
    if (widget.modus != 'krank') {
      widget.api.kollegen().then((k) {
        if (mounted) setState(() => _kollegen = k);
      }).catchError((_) {});
    }
  }

  bool get _einTag => _zeitraum.start == _zeitraum.end;

  Future<void> _tageBerechnen() async {
    try {
      final t = await widget.api.arbeitstage(isoDatum(_zeitraum.start), isoDatum(_zeitraum.end), _halbtag && _einTag);
      if (mounted) setState(() => _tage = t);
    } catch (_) {}
  }

  Future<void> _waehlen() async {
    final heute = DateTime.now();
    final r = await showDateRangePicker(
      context: context,
      initialDateRange: _zeitraum,
      firstDate: widget.modus == 'krank' ? heute.subtract(const Duration(days: 14)) : heute.subtract(const Duration(days: 30)),
      lastDate: DateTime(heute.year + 1, 12, 31),
      helpText: widget.modus == 'krank' ? 'Krank von – voraussichtlich bis' : 'Urlaub von – bis',
    );
    if (r != null) {
      setState(() {
        _zeitraum = r;
        if (!_einTag) _halbtag = false;
      });
      _tageBerechnen();
    }
  }

  Future<void> _senden() async {
    setState(() {
      _laeuft = true;
      _fehler = null;
    });
    try {
      await widget.api.abwesenheitAnlegen(
        art: _art,
        von: isoDatum(_zeitraum.start),
        bis: isoDatum(_zeitraum.end),
        halbtag: _halbtag && _einTag,
        kommentar: _kommentar.text.trim(),
        vertretung: _vertretung,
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
    final krank = widget.modus == 'krank';
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.of(context).viewInsets.bottom + 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(krank ? 'Krank melden' : 'Urlaub beantragen', style: t.textTheme.titleLarge),
          const SizedBox(height: 12),
          if (krank)
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'krank', label: Text('Ich bin krank')),
                ButtonSegment(value: 'kind_krank', label: Text('Kind krank')),
              ],
              selected: {_art},
              onSelectionChanged: (s) => setState(() => _art = s.first),
            ),
          if (krank) const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _waehlen,
            icon: const Icon(Icons.date_range),
            label: Text(_einTag ? datumDE(isoDatum(_zeitraum.start)) : '${datumDE(isoDatum(_zeitraum.start))} – ${datumDE(isoDatum(_zeitraum.end))}'),
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(50)),
          ),
          if (!krank && _einTag)
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Nur halber Tag'),
              value: _halbtag,
              onChanged: (v) {
                setState(() => _halbtag = v);
                _tageBerechnen();
              },
            ),
          if (_tage != null && !krank)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('${tage(_tage)} Urlaubstag${_tage == 1 ? '' : 'e'} (ohne Feiertage und freie Tage)', style: t.textTheme.bodyMedium),
            ),
          if (krank)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                'Keine Diagnose angeben. Die Krankmeldung (eAU) holt die Praxis bei deiner Krankenkasse ab, du musst nichts hochladen. '
                'Bitte ab dem 4. Tag (oder wie im Vertrag vereinbart) zum Arzt gehen.',
                style: t.textTheme.bodySmall,
              ),
            ),
          if (!krank && _kollegen.isNotEmpty) ...[
            const SizedBox(height: 12),
            DropdownButtonFormField<String?>(
              initialValue: _vertretung,
              decoration: const InputDecoration(labelText: 'Vertretung (optional)', border: OutlineInputBorder()),
              items: [
                const DropdownMenuItem<String?>(value: null, child: Text('keine')),
                for (final k in _kollegen) DropdownMenuItem<String?>(value: k['id'] as String, child: Text(k['name'] as String)),
              ],
              onChanged: (v) => setState(() => _vertretung = v),
            ),
          ],
          const SizedBox(height: 12),
          TextField(
            controller: _kommentar,
            decoration: InputDecoration(labelText: krank ? 'Nachricht (optional)' : 'Kommentar (optional)', border: const OutlineInputBorder()),
          ),
          if (_fehler != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(_fehler!, style: TextStyle(color: t.colorScheme.error))),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _laeuft ? null : _senden,
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
            child: Text(krank ? 'Krankmeldung senden' : 'Antrag senden'),
          ),
        ],
      ),
    );
  }
}
