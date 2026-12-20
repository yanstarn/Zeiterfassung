import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:nfc_manager/ndef_record.dart';
import 'package:zeiterfassung/api.dart';
import 'package:zeiterfassung/format.dart';
import 'package:zeiterfassung/nfc.dart';

void main() {
  group('Format', () {
    test('Stunden', () {
      expect(stunden(450), '7:30');
      expect(stunden(-65, vorzeichen: true), '−1:05');
      expect(stunden(15, vorzeichen: true), '+0:15');
      expect(stunden(0, vorzeichen: true), '0:00');
    });
    test('Datum', () {
      expect(datumDE('2027-01-04'), '04.01.2027');
      expect(datumDE('2027-01-04 00:00:00.000Z'), '04.01.2027');
      expect(datumKurz('2027-01-04'), '04.01.');
      expect(monatName('2027-03'), 'März 2027');
      expect(isoDatum(DateTime(2027, 2, 3)), '2027-02-03');
    });
    test('Tage', () {
      expect(tage(2.5), '2,5');
      expect(tage(3), '3');
    });
  });

  group('Server-Adresse', () {
    test('ergänzt http und Port', () {
      expect(Api.normalisiereServer('192.168.178.10'), 'http://192.168.178.10:8090');
      expect(Api.normalisiereServer('praxis-mac.local/'), 'http://praxis-mac.local:8090');
      expect(Api.normalisiereServer('http://10.0.0.5:9000'), 'http://10.0.0.5:9000');
      expect(Api.normalisiereServer('https://zeit.praxis.de'), 'https://zeit.praxis.de');
    });
  });

  group('NFC', () {
    test('Tag-Code aus Link', () {
      expect(tagCodeAusText('zeiterfassung://stempeln?tag=k7m2p9xq4t'), 'k7m2p9xq4t');
      expect(tagCodeAusText('https://irgendwas.de/?a=1&tag=abc_123'), 'abc_123');
      expect(tagCodeAusText('zeiterfassung://stempeln'), isNull);
    });
    test('URI-Record ohne Präfix', () {
      final text = 'zeiterfassung://stempeln?tag=k7m2p9xq4t';
      final r = NdefRecord(
        typeNameFormat: TypeNameFormat.wellKnown,
        type: Uint8List.fromList(ascii.encode('U')),
        identifier: Uint8List(0),
        payload: Uint8List.fromList([0x00, ...utf8.encode(text)]),
      );
      expect(ndefRecordText(r), text);
      expect(tagCodeAusNachricht(NdefMessage(records: [r])), 'k7m2p9xq4t');
    });
    test('URI-Record mit https-Präfix', () {
      final r = NdefRecord(
        typeNameFormat: TypeNameFormat.wellKnown,
        type: Uint8List.fromList(ascii.encode('U')),
        identifier: Uint8List(0),
        payload: Uint8List.fromList([0x04, ...utf8.encode('praxis.de/t?tag=eingang1')]),
      );
      expect(ndefRecordText(r), 'https://praxis.de/t?tag=eingang1');
    });
  });
}
