import 'dart:convert';
import 'dart:math';

import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

/// Eine Stempelung, die ohne Verbindung zum Server erfasst wurde.
class OfflineBuchung {
  OfflineBuchung({required this.id, required this.aktion, required this.zeitpunkt, this.tag, this.kommentar});

  /// Eindeutige Kennung: verhindert Doppelbuchungen, wenn das Senden wiederholt wird.
  final String id;

  /// kommen | gehen | pause_start | pause_ende
  final String aktion;
  final DateTime zeitpunkt;
  final String? tag;
  final String? kommentar;

  Map<String, dynamic> toJson() => {
        'id': id,
        'aktion': aktion,
        'zeitpunkt': zeitpunkt.toUtc().toIso8601String(),
        'tag': tag,
        'kommentar': kommentar,
      };

  factory OfflineBuchung.fromJson(Map<String, dynamic> j) => OfflineBuchung(
        id: j['id'] as String,
        aktion: j['aktion'] as String,
        zeitpunkt: DateTime.parse(j['zeitpunkt'] as String),
        tag: j['tag'] as String?,
        kommentar: j['kommentar'] as String?,
      );
}

/// Eine Offline-Buchung, die der Server abgelehnt hat (z.B. zu alt oder Monat abgeschlossen).
class FehlgeschlageneBuchung {
  FehlgeschlageneBuchung(this.buchung, this.grund);
  final OfflineBuchung buchung;
  final String grund;

  Map<String, dynamic> toJson() => {'buchung': buchung.toJson(), 'grund': grund};
  factory FehlgeschlageneBuchung.fromJson(Map<String, dynamic> j) =>
      FehlgeschlageneBuchung(OfflineBuchung.fromJson(j['buchung'] as Map<String, dynamic>), j['grund'] as String);
}

/// Berechnet den Status nach einer Folge von Aktionen ("aus" | "da" | "pause").
String statusNach(String start, Iterable<String> aktionen) {
  var s = start;
  for (final a in aktionen) {
    if (a == 'kommen') {
      s = 'da';
    } else if (a == 'gehen') {
      s = 'aus';
    } else if (a == 'pause_start' && s == 'da') {
      s = 'pause';
    } else if (a == 'pause_ende' && s == 'pause') {
      s = 'da';
    }
  }
  return s;
}

/// Was beim NFC-Tag (auto) passiert: Kommen, wenn nicht da, sonst Gehen.
String autoAktion(String status) => status == 'aus' ? 'kommen' : 'gehen';

/// Warteschlange der offline erfassten Buchungen, dauerhaft auf dem Handy gespeichert.
class OfflineSpeicher {
  OfflineSpeicher(this._prefs);

  static const _kWarteschlange = 'offline_warteschlange';
  static const _kFehler = 'offline_fehler';
  static const _kStatus = 'letzter_status';

  final SharedPreferences _prefs;
  bool _sendetGerade = false;

  static Future<OfflineSpeicher> laden() async => OfflineSpeicher(await SharedPreferences.getInstance());

  List<OfflineBuchung> get wartend {
    final roh = _prefs.getString(_kWarteschlange);
    if (roh == null) return [];
    return (jsonDecode(roh) as List).map((e) => OfflineBuchung.fromJson(e as Map<String, dynamic>)).toList();
  }

  List<FehlgeschlageneBuchung> get fehlgeschlagen {
    final roh = _prefs.getString(_kFehler);
    if (roh == null) return [];
    return (jsonDecode(roh) as List).map((e) => FehlgeschlageneBuchung.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<void> _speichern(List<OfflineBuchung> liste) =>
      _prefs.setString(_kWarteschlange, jsonEncode(liste.map((e) => e.toJson()).toList()));

  Future<void> _fehlerSpeichern(List<FehlgeschlageneBuchung> liste) =>
      _prefs.setString(_kFehler, jsonEncode(liste.map((e) => e.toJson()).toList()));

  static String neueId() {
    final r = Random.secure();
    return List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
  }

  Future<OfflineBuchung> hinzufuegen({required String aktion, String? tag, String? kommentar, DateTime? zeitpunkt}) async {
    final b = OfflineBuchung(id: neueId(), aktion: aktion, zeitpunkt: zeitpunkt ?? DateTime.now(), tag: tag, kommentar: kommentar);
    await _speichern([...wartend, b]);
    return b;
  }

  Future<void> fehlerVerwerfen() => _prefs.remove(_kFehler);

  /// Letzte Antwort von /api/zeit/status, damit die App auch ohne Verbindung etwas anzeigt.
  Map<String, dynamic>? get letzterStatus {
    final roh = _prefs.getString(_kStatus);
    return roh == null ? null : jsonDecode(roh) as Map<String, dynamic>;
  }

  Future<void> statusMerken(Map<String, dynamic> s) => _prefs.setString(_kStatus, jsonEncode(s));

  /// Sendet alle wartenden Buchungen der Reihe nach. Liefert die Anzahl übertragener Buchungen.
  /// Bricht ab, sobald der Server nicht erreichbar ist; abgelehnte Buchungen landen in [fehlgeschlagen].
  Future<int> senden(Api api) async {
    if (_sendetGerade) return 0;
    _sendetGerade = true;
    var gesendet = 0;
    try {
      while (wartend.isNotEmpty) {
        final b = wartend.first;
        try {
          await api.stempeln(
            aktion: b.aktion,
            tag: b.tag,
            kommentar: b.kommentar,
            offlineZeitpunkt: b.zeitpunkt,
            clientId: b.id,
          );
          gesendet++;
        } on ApiException catch (e) {
          if (e.code == 'offline' || e.code == 'abgemeldet') break;
          await _fehlerSpeichern([...fehlgeschlagen, FehlgeschlageneBuchung(b, e.message)]);
        }
        await _speichern(wartend.where((x) => x.id != b.id).toList());
      }
    } finally {
      _sendetGerade = false;
    }
    return gesendet;
  }
}
