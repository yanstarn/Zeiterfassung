import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;

import 'package:nfc_manager/nfc_manager.dart';
import 'package:nfc_manager/ndef_record.dart';
import 'package:nfc_manager_ndef/nfc_manager_ndef.dart';

/// Präfixe der NDEF-URI-Records (NFC Forum URI RTD).
const _uriPraefixe = [
  '', 'http://www.', 'https://www.', 'http://', 'https://', 'tel:', 'mailto:', //
  'ftp://anonymous:anonymous@', 'ftp://ftp.', 'ftps://', 'sftp://', 'smb://', 'nfs://', 'ftp://',
  'dav://', 'news:', 'telnet://', 'imap:', 'rtsp://', 'urn:', 'pop:', 'sip:', 'sips:', 'tftp:',
  'btspp://', 'btl2cap://', 'btgoep://', 'tcpobex://', 'irdaobex://', 'file://', 'urn:epc:id:',
  'urn:epc:tag:', 'urn:epc:pat:', 'urn:epc:raw:', 'urn:epc:', 'urn:nfc:',
];

/// Holt den Tag-Code aus einem Link wie "zeiterfassung://stempeln?tag=abc123".
String? tagCodeAusText(String text) {
  final m = RegExp(r'[?&]tag=([A-Za-z0-9_\-]{4,100})').firstMatch(text);
  return m?.group(1);
}

/// Wandelt einen NDEF-Record in Text um (URI- und Text-Records).
String ndefRecordText(NdefRecord r) {
  if (r.payload.isEmpty) return '';
  final typ = ascii.decode(r.type, allowInvalid: true);
  if (r.typeNameFormat == TypeNameFormat.wellKnown && typ == 'U') {
    final code = r.payload.first;
    final praefix = code < _uriPraefixe.length ? _uriPraefixe[code] : '';
    return praefix + utf8.decode(r.payload.sublist(1), allowMalformed: true);
  }
  if (r.typeNameFormat == TypeNameFormat.wellKnown && typ == 'T') {
    final langLen = r.payload.first & 0x3f;
    return utf8.decode(r.payload.sublist(1 + langLen), allowMalformed: true);
  }
  return utf8.decode(r.payload, allowMalformed: true);
}

String? tagCodeAusNachricht(NdefMessage? msg) {
  if (msg == null) return null;
  for (final r in msg.records) {
    final code = tagCodeAusText(ndefRecordText(r));
    if (code != null) return code;
  }
  return null;
}

class NfcErgebnis {
  NfcErgebnis({this.code, this.fehler});
  final String? code;
  final String? fehler;
}

/// Liest einen Praxis-Tag. Auf dem iPhone erscheint dabei das System-Fenster „Bereit zum Scannen“.
Future<NfcErgebnis> tagLesen() async {
  final verfuegbar = await NfcManager.instance.checkAvailability();
  if (verfuegbar == NfcAvailability.unsupported) {
    return NfcErgebnis(fehler: 'Dieses Handy hat kein NFC. Bitte manuell stempeln.');
  }
  if (verfuegbar == NfcAvailability.disabled) {
    return NfcErgebnis(fehler: 'NFC ist ausgeschaltet. Bitte in den Einstellungen einschalten.');
  }
  final fertig = Completer<NfcErgebnis>();
  await NfcManager.instance.startSession(
    pollingOptions: {NfcPollingOption.iso14443},
    alertMessageIos: 'Halte dein iPhone an den Praxis-Tag.',
    onDiscovered: (NfcTag tag) async {
      String? code;
      try {
        final ndef = Ndef.from(tag);
        code = tagCodeAusNachricht(ndef?.cachedMessage) ?? tagCodeAusNachricht(await ndef?.read());
      } catch (_) {
        code = null;
      }
      if (code == null) {
        await NfcManager.instance.stopSession(errorMessageIos: 'Das ist kein Praxis-Tag.');
        if (!fertig.isCompleted) fertig.complete(NfcErgebnis(fehler: 'Das ist kein Praxis-Tag.'));
      } else {
        await NfcManager.instance.stopSession(alertMessageIos: 'Tag erkannt');
        if (!fertig.isCompleted) fertig.complete(NfcErgebnis(code: code));
      }
    },
    onSessionErrorIos: (err) {
      if (!fertig.isCompleted) fertig.complete(NfcErgebnis(fehler: null));
    },
  );
  // Android zeigt kein System-Fenster: nach 30 Sekunden aufgeben
  if (Platform.isAndroid) {
    Future.delayed(const Duration(seconds: 30), () async {
      if (!fertig.isCompleted) {
        await NfcManager.instance.stopSession();
        fertig.complete(NfcErgebnis(fehler: 'Kein Tag erkannt.'));
      }
    });
  }
  return fertig.future;
}

Future<void> nfcAbbrechen() async {
  try {
    await NfcManager.instance.stopSession();
  } catch (_) {}
}
