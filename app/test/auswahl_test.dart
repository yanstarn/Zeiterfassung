import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:zeiterfassung/api.dart';
import 'package:zeiterfassung/screens/stempel_knopf.dart';
import 'package:zeiterfassung/screens/stempeln_screen.dart';

String _heute() {
  final d = DateTime.now();
  return '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

void main() {
  test('Feierabend gilt als früh, wenn mehr als 1 Stunde zum Soll fehlt', () {
    expect(fruehFeierabend({'soll': 480, 'ist': 120}), isTrue);
    expect(fruehFeierabend({'soll': 480, 'ist': 430}), isFalse);
    expect(fruehFeierabend({'soll': 0, 'ist': 30}), isFalse);
    expect(fruehFeierabend(null), isFalse);
  });

  group('Logo antippen während der Arbeit', () {
    late List<Map<String, dynamic>> gestempelt;

    Future<void> aufbauen(WidgetTester tester, String status) async {
      SharedPreferences.setMockInitialValues({
        'server_url': 'http://praxis:8090',
        'token': 't',
        'user': jsonEncode({'id': 'u1', 'name': 'Anna'}),
      });
      gestempelt = [];
      final vorlage = jsonDecode(File('test/daten/status.json').readAsStringSync()) as Map<String, dynamic>;
      final heute = Map<String, dynamic>.from(vorlage['heute'] as Map)
        ..['datum'] = _heute()
        ..['status'] = status
        ..['beginn'] = '08:00'
        ..['ist'] = 120
        ..['soll'] = 480
        ..['abwesenheit'] = null
        ..['feiertag'] = null;
      vorlage['heute'] = heute;
      vorlage['logo'] = '';
      final client = MockClient((req) async {
        if (req.url.path == '/api/zeit/status') return http.Response.bytes(utf8.encode(jsonEncode(vorlage)), 200);
        if (req.url.path == '/api/zeit/stempeln') {
          final b = jsonDecode(req.body) as Map<String, dynamic>;
          gestempelt.add(b);
          return http.Response(jsonEncode({'typ': b['aktion'], 'text': 'OK', 'uhrzeit': '10:00'}), 200);
        }
        return http.Response(jsonEncode({'items': []}), 200);
      });
      final api = await Api.mitClient(client);
      await tester.pumpWidget(MaterialApp(home: StempelnScreen(api: api, onAbgemeldet: () {})));
      await tester.pumpAndSettle();
    }

    testWidgets('bietet Pause oder Feierabend an und fragt bei frühem Feierabend nach', (tester) async {
      await aufbauen(tester, 'da');
      await tester.tap(find.byType(StempelKnopf));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wahl_pause')), findsOneWidget);
      expect(find.byKey(const Key('wahl_gehen')), findsOneWidget);

      await tester.tap(find.byKey(const Key('wahl_gehen')));
      await tester.pumpAndSettle();
      expect(find.text('Wirklich Feierabend?'), findsOneWidget);
      await tester.tap(find.text('Zurück'));
      await tester.pumpAndSettle();
      expect(gestempelt, isEmpty, reason: 'Zurück stempelt nicht');

      await tester.tap(find.byType(StempelKnopf));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('wahl_pause')));
      await tester.pumpAndSettle();
      expect(gestempelt.single['aktion'], 'pause_start');
    });

    testWidgets('in der Pause beendet das Logo die Pause statt auszustempeln', (tester) async {
      await aufbauen(tester, 'pause');
      await tester.tap(find.byType(StempelKnopf));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('wahl_pause_ende')));
      await tester.pumpAndSettle();
      expect(gestempelt.single['aktion'], 'pause_ende');
    });
  });
}
