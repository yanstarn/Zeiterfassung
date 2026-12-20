import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:zeiterfassung/api.dart';
import 'package:zeiterfassung/offline.dart';

void main() {
  test('Status nach Aktionen und automatische Aktion', () {
    expect(statusNach('aus', ['kommen']), 'da');
    expect(statusNach('da', ['pause_start']), 'pause');
    expect(statusNach('pause', ['pause_ende', 'gehen']), 'aus');
    expect(autoAktion('aus'), 'kommen');
    expect(autoAktion('pause'), 'gehen');
  });

  group('Offline-Warteschlange', () {
    late List<Map<String, dynamic>> gesendet;
    late bool serverErreichbar;

    Future<(Api, OfflineSpeicher)> aufbauen() async {
      SharedPreferences.setMockInitialValues({'server_url': 'http://praxis:8090', 'token': 't'});
      gesendet = [];
      serverErreichbar = false;
      final client = MockClient((req) async {
        if (!serverErreichbar) throw http.ClientException('keine Verbindung');
        final body = jsonDecode(req.body) as Map<String, dynamic>;
        if (body['aktion'] == 'pause_start') {
          return http.Response.bytes(utf8.encode(jsonEncode({'message': 'Die Offline-Buchung ist älter als 7 Tage.'})), 400);
        }
        gesendet.add(body);
        return http.Response(jsonEncode({'typ': body['aktion'], 'text': 'ok', 'uhrzeit': '08:00'}), 200);
      });
      return (await Api.mitClient(client), await OfflineSpeicher.laden());
    }

    test('speichert ohne Verbindung und sendet später in der richtigen Reihenfolge', () async {
      final (api, speicher) = await aufbauen();
      await speicher.hinzufuegen(aktion: 'kommen', zeitpunkt: DateTime.utc(2027, 1, 4, 7));
      await speicher.hinzufuegen(aktion: 'gehen', zeitpunkt: DateTime.utc(2027, 1, 4, 11));
      expect(await speicher.senden(api), 0, reason: 'ohne Verbindung wird nichts gesendet');
      expect(speicher.wartend.length, 2);

      serverErreichbar = true;
      expect(await speicher.senden(api), 2);
      expect(speicher.wartend, isEmpty);
      expect(gesendet.map((b) => b['aktion']), ['kommen', 'gehen']);
      expect(gesendet.first['offline_zeitpunkt'], '2027-01-04T07:00:00.000Z');
      expect(gesendet.first['client_id'], isNotEmpty);
    });

    test('abgelehnte Buchungen werden gemeldet und blockieren den Rest nicht', () async {
      final (api, speicher) = await aufbauen();
      serverErreichbar = true;
      await speicher.hinzufuegen(aktion: 'pause_start');
      await speicher.hinzufuegen(aktion: 'gehen');
      expect(await speicher.senden(api), 1);
      expect(speicher.wartend, isEmpty);
      expect(speicher.fehlgeschlagen.single.grund, contains('älter als 7 Tage'));
      await speicher.fehlerVerwerfen();
      expect(speicher.fehlgeschlagen, isEmpty);
    });

    test('bleibt nach Neustart der App erhalten', () async {
      final (_, speicher) = await aufbauen();
      await speicher.hinzufuegen(aktion: 'kommen', tag: 'k7m2p9xq4t');
      final neu = await OfflineSpeicher.laden();
      expect(neu.wartend.single.tag, 'k7m2p9xq4t');
    });
  });
}
