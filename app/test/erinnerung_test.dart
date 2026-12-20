import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:zeiterfassung/erinnerung.dart';
import 'package:zeiterfassung/offline.dart';

void main() {
  test('Erinnerung: Beginn + Soll + gesetzliche Pause + Puffer', () {
    final b = DateTime(2027, 3, 1, 7, 30);
    expect(erinnerungsZeit(b, 480, 60), DateTime(2027, 3, 1, 17, 0)); // 8 h + 30 min + 60 min
    expect(erinnerungsZeit(b, 300, 30), DateTime(2027, 3, 1, 13, 0)); // 5 h, keine Pause
    expect(erinnerungsZeit(b, 0, 60), DateTime(2027, 3, 1, 17, 0)); // ohne Soll: 8 h
    expect(erinnerungsZeit(b, 600, 0), DateTime(2027, 3, 1, 18, 15)); // 10 h + 45 min
  });

  test('Beginn kommt vom Server oder aus der Offline-Warteschlange', () {
    final jetzt = DateTime(2027, 3, 1, 12, 0);
    expect(beginnHeute({'heute': {'datum': '2027-03-01', 'beginn': '07:45'}}, [], jetzt), DateTime(2027, 3, 1, 7, 45));
    expect(beginnHeute({'heute': {'datum': '2027-02-28', 'beginn': '07:45'}}, [], jetzt), isNull);
    final offline = OfflineBuchung(id: 'x', aktion: 'kommen', zeitpunkt: DateTime(2027, 3, 1, 8, 5));
    expect(beginnHeute({'heute': {'datum': '2027-03-01', 'beginn': ''}}, [offline], jetzt), DateTime(2027, 3, 1, 8, 5));
  });

  test('Antragsstatus: meldet nur neue Entscheidungen', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    final antrag = {'id': 'a1', 'art': 'urlaub', 'von': '2027-07-05 00:00:00.000Z', 'status': 'beantragt'};
    expect(await Erinnerungen.antraegePruefen(prefs, [antrag], []), isEmpty);
    final genehmigt = {...antrag, 'status': 'genehmigt'};
    expect(await Erinnerungen.antraegePruefen(prefs, [genehmigt], []), ['Urlaubsantrag ab 05.07. wurde genehmigt.']);
    expect(await Erinnerungen.antraegePruefen(prefs, [genehmigt], []), isEmpty);
    final k = {'id': 'k1', 'datum': '2027-03-02 00:00:00.000Z', 'status': 'beantragt'};
    await Erinnerungen.antraegePruefen(prefs, [], [k]);
    expect(await Erinnerungen.antraegePruefen(prefs, [], [{...k, 'status': 'abgelehnt'}]), ['Korrekturantrag vom 02.03. wurde abgelehnt.']);
  });
}
