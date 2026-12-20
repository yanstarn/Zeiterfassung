import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Fehler vom Server, mit lesbarer deutscher Meldung.
class ApiException implements Exception {
  ApiException(this.message, {this.status = 0, this.code});

  final String message;
  final int status;
  final String? code;

  @override
  String toString() => message;
}

/// Zugriff auf den PocketBase-Server in der Praxis.
class Api {
  Api._(this._prefs, [http.Client? client]) : _client = client ?? http.Client();

  /// Für Tests: eigener HTTP-Client.
  static Future<Api> mitClient(http.Client client) async {
    final api = Api._(await SharedPreferences.getInstance(), client);
    return api;
  }

  static const _kServer = 'server_url';
  static const _kToken = 'token';
  static const _kUser = 'user';
  static const _kGeraet = 'geraet_id';

  final SharedPreferences _prefs;
  final http.Client _client;

  static Future<Api> laden() async {
    final prefs = await SharedPreferences.getInstance();
    final api = Api._(prefs);
    if (prefs.getString(_kGeraet) == null) {
      final r = Random.secure();
      final id = List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
      await prefs.setString(_kGeraet, id);
    }
    return api;
  }

  String get serverUrl => _prefs.getString(_kServer) ?? '';
  String get token => _prefs.getString(_kToken) ?? '';
  String get geraetId => _prefs.getString(_kGeraet) ?? '';
  bool get angemeldet => token.isNotEmpty && serverUrl.isNotEmpty;

  Map<String, dynamic> get benutzer {
    final roh = _prefs.getString(_kUser);
    if (roh == null) return {};
    return jsonDecode(roh) as Map<String, dynamic>;
  }

  /// Normalisiert die Server-Adresse: "192.168.178.10" -> "http://192.168.178.10:8090"
  static String normalisiereServer(String eingabe) {
    var s = eingabe.trim();
    if (s.isEmpty) return s;
    if (!s.startsWith('http://') && !s.startsWith('https://')) s = 'http://$s';
    final uri = Uri.parse(s);
    if (!uri.hasPort && uri.scheme == 'http') s = '${uri.scheme}://${uri.host}:8090${uri.path}';
    while (s.endsWith('/')) {
      s = s.substring(0, s.length - 1);
    }
    return s;
  }

  Future<dynamic> _req(String method, String pfad, {Object? body, Map<String, String>? query}) async {
    if (serverUrl.isEmpty) throw ApiException('Keine Server-Adresse eingestellt.');
    final uri = Uri.parse('$serverUrl$pfad').replace(queryParameters: query);
    final headers = {
      'Content-Type': 'application/json',
      if (token.isNotEmpty) 'Authorization': token,
    };
    http.Response res;
    try {
      final req = http.Request(method, uri)..headers.addAll(headers);
      if (body != null) req.body = jsonEncode(body);
      res = await http.Response.fromStream(await _client.send(req).timeout(const Duration(seconds: 12)));
    } catch (_) {
      throw ApiException(
        'Server nicht erreichbar. Bist du im Praxis-WLAN (oder per VPN verbunden)?',
        code: 'offline',
      );
    }
    dynamic daten;
    try {
      daten = res.body.isEmpty ? null : jsonDecode(utf8.decode(res.bodyBytes));
    } catch (_) {
      daten = null;
    }
    if (res.statusCode == 401 && pfad != '/api/collections/users/auth-with-password') {
      await abmelden();
      throw ApiException('Bitte neu anmelden.', status: 401, code: 'abgemeldet');
    }
    if (res.statusCode >= 300) {
      var msg = (daten is Map && daten['message'] is String) ? daten['message'] as String : 'Fehler ${res.statusCode}';
      if (daten is Map && daten['data'] is Map && (daten['data'] as Map).isNotEmpty) {
        final felder = (daten['data'] as Map).values.map((v) => v is Map ? v['message'] : v).join(', ');
        msg = '$msg ($felder)';
      }
      throw ApiException(msg, status: res.statusCode, code: daten is Map ? daten['code']?.toString() : null);
    }
    return daten;
  }

  // ------------------------------------------------------------------ Login

  Future<void> anmelden(String server, String email, String passwort) async {
    await _prefs.setString(_kServer, normalisiereServer(server));
    await _prefs.remove(_kToken);
    try {
      final r = await _req('POST', '/api/collections/users/auth-with-password', body: {
        'identity': email.trim(),
        'password': passwort,
      });
      final record = (r as Map<String, dynamic>)['record'] as Map<String, dynamic>?;
      if (record?['rolle'] == 'terminal') {
        throw ApiException('Das ist der Zugang fürs Empfangs-Tablet. Bitte mit deinem eigenen Zugang anmelden.', status: 403);
      }
      await _speichereAuth(r);
    } on ApiException catch (e) {
      if (e.status == 400) throw ApiException('E-Mail oder Passwort falsch, oder der Zugang ist deaktiviert.');
      rethrow;
    }
  }

  Future<void> _speichereAuth(Map<String, dynamic> r) async {
    await _prefs.setString(_kToken, r['token'] as String);
    await _prefs.setString(_kUser, jsonEncode(r['record']));
  }

  /// Verlängert die Anmeldung. Ohne Netz bleibt der alte Token erhalten.
  Future<void> erneuern() async {
    if (!angemeldet) return;
    try {
      final r = await _req('POST', '/api/collections/users/auth-refresh');
      await _speichereAuth(r as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (e.code == 'offline') return;
      rethrow;
    }
  }

  Future<void> abmelden() async {
    await _prefs.remove(_kToken);
    await _prefs.remove(_kUser);
  }

  Future<void> passwortAendern(String alt, String neu) async {
    final id = benutzer['id'];
    await _req('PATCH', '/api/collections/users/records/$id', body: {
      'oldPassword': alt,
      'password': neu,
      'passwordConfirm': neu,
    });
    // Nach Passwortänderung ist der alte Token ungültig: neu anmelden
    final email = benutzer['email'] as String;
    await anmelden(serverUrl, email, neu);
  }

  // --------------------------------------------------------------- Stempeln

  /// aktion: auto | kommen | gehen | pause_start | pause_ende
  /// Bei [offlineZeitpunkt] wurde die Buchung ohne Verbindung erfasst und wird jetzt nachgereicht.
  Future<Map<String, dynamic>> stempeln({
    String aktion = 'auto',
    String? tag,
    String? kommentar,
    DateTime? offlineZeitpunkt,
    String? clientId,
  }) async {
    final r = await _req('POST', '/api/zeit/stempeln', body: {
      'aktion': aktion,
      'tag': ?tag,
      'geraet_id': geraetId,
      if (kommentar != null && kommentar.isNotEmpty) 'kommentar': kommentar,
      if (offlineZeitpunkt != null) 'offline_zeitpunkt': offlineZeitpunkt.toUtc().toIso8601String(),
      'client_id': ?clientId,
    });
    return r as Map<String, dynamic>;
  }

  /// PIN fürs Empfangs-Tablet setzen (leer = löschen).
  Future<void> pinSetzen(String pin) async {
    await _req('POST', '/api/zeit/pin', body: {'pin': pin});
  }

  Future<Map<String, dynamic>> status() async => await _req('GET', '/api/zeit/status') as Map<String, dynamic>;

  Future<Map<String, dynamic>> konto(String monat) async =>
      await _req('GET', '/api/zeit/konto', query: {'monat': monat}) as Map<String, dynamic>;

  Future<Map<String, dynamic>> urlaub(int jahr) async =>
      await _req('GET', '/api/zeit/urlaub', query: {'jahr': '$jahr'}) as Map<String, dynamic>;

  Future<double> arbeitstage(String von, String bis, bool halbtag) async {
    final r = await _req('GET', '/api/zeit/arbeitstage', query: {'von': von, 'bis': bis, 'halbtag': '$halbtag'});
    return ((r as Map)['tage'] as num).toDouble();
  }

  Future<List<dynamic>> team(String von, String bis) async {
    final r = await _req('GET', '/api/zeit/team', query: {'von': von, 'bis': bis});
    return (r as Map)['abwesenheiten'] as List<dynamic>;
  }

  // --------------------------------------------------------- Abwesenheiten

  /// Aktive Kollegen (für die Auswahl der Urlaubsvertretung).
  Future<List<Map<String, dynamic>>> kollegen() async {
    final r = await _req('GET', '/api/zeit/kollegen');
    return ((r as Map)['kollegen'] as List<dynamic>).cast<Map<String, dynamic>>();
  }

  Future<List<dynamic>> meineAbwesenheiten() async {
    final r = await _req('GET', '/api/collections/abwesenheiten/records', query: {
      'perPage': '200',
      'sort': '-von',
      'filter': 'mitarbeiter = "${benutzer['id']}"',
    });
    return (r as Map)['items'] as List<dynamic>;
  }

  Future<Map<String, dynamic>> abwesenheitAnlegen({
    required String art,
    required String von,
    required String bis,
    bool halbtag = false,
    String kommentar = '',
    String? vertretung,
  }) async {
    final r = await _req('POST', '/api/collections/abwesenheiten/records', body: {
      'art': art,
      'von': von,
      'bis': bis,
      'halbtag': halbtag,
      'kommentar': kommentar,
      'vertretung': ?vertretung,
      'mitarbeiter': benutzer['id'],
      'status': 'beantragt',
    });
    return r as Map<String, dynamic>;
  }

  Future<void> abwesenheitZurueckziehen(String id) async {
    await _req('DELETE', '/api/collections/abwesenheiten/records/$id');
  }

  // ----------------------------------------------------- Korrekturanträge

  Future<void> korrekturBeantragen({
    required String datum,
    required String uhrzeit,
    required String typ,
    required String grund,
  }) async {
    await _req('POST', '/api/collections/korrekturantraege/records', body: {
      'datum': datum,
      'uhrzeit': uhrzeit,
      'typ': typ,
      'grund': grund,
      'mitarbeiter': benutzer['id'],
      'status': 'beantragt',
    });
  }

  Future<List<dynamic>> meineKorrekturen() async {
    final r = await _req('GET', '/api/collections/korrekturantraege/records', query: {
      'perPage': '50',
      'sort': '-created',
      'filter': 'mitarbeiter = "${benutzer['id']}"',
    });
    return (r as Map)['items'] as List<dynamic>;
  }
}
