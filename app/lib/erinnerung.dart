import 'dart:convert';

import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:timezone/data/latest.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

import 'offline.dart';

/// Wann „Noch eingestempelt?“ erinnern soll: Beginn + Soll + gesetzliche Pause + Puffer.
/// Ohne Soll an dem Tag wird mit 8 Stunden gerechnet.
DateTime erinnerungsZeit(DateTime beginn, int sollMinuten, int pufferMinuten) {
  final soll = sollMinuten > 0 ? sollMinuten : 480;
  final pause = soll > 540 ? 45 : (soll > 360 ? 30 : 0);
  return beginn.add(Duration(minutes: soll + pause + pufferMinuten));
}

/// Beginn heute: aus dem Server-Status ("HH:MM") oder aus einer offline gespeicherten Kommen-Buchung.
DateTime? beginnHeute(Map<String, dynamic>? status, List<OfflineBuchung> wartend, DateTime jetzt) {
  final heute = status?['heute'] as Map<String, dynamic>?;
  final datum = heute?['datum'] as String?;
  final beginn = heute?['beginn'] as String?;
  final heuteIso = '${jetzt.year}-${jetzt.month.toString().padLeft(2, '0')}-${jetzt.day.toString().padLeft(2, '0')}';
  if (datum == heuteIso && beginn != null && RegExp(r'^\d{2}:\d{2}$').hasMatch(beginn)) {
    final t = beginn.split(':');
    return DateTime(jetzt.year, jetzt.month, jetzt.day, int.parse(t[0]), int.parse(t[1]));
  }
  for (final b in wartend) {
    final z = b.zeitpunkt.toLocal();
    if ((b.aktion == 'kommen' || b.aktion == 'auto') && z.year == jetzt.year && z.month == jetzt.month && z.day == jetzt.day) return z;
  }
  return null;
}

/// Lokale Benachrichtigungen auf dem Handy. Sie funktionieren ohne Internet und
/// ohne Push-Dienst (kein Google/Apple-Konto der Praxis nötig).
class Erinnerungen {
  Erinnerungen._();

  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _bereit = false;
  static const _idAusstempeln = 1;
  static const _kAntraege = 'antragsstatus';

  static const _details = NotificationDetails(
    android: AndroidNotificationDetails(
      'erinnerungen',
      'Erinnerungen',
      channelDescription: 'Erinnerung ans Ausstempeln und Antworten auf Anträge',
      importance: Importance.high,
      priority: Priority.high,
    ),
    iOS: DarwinNotificationDetails(),
  );

  static Future<void> init() async {
    if (_bereit) return;
    try {
      tzdata.initializeTimeZones();
      await _plugin.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('@mipmap/ic_launcher'),
          iOS: DarwinInitializationSettings(requestAlertPermission: false, requestBadgePermission: false, requestSoundPermission: false),
        ),
      );
      _bereit = true;
    } catch (_) {
      // z.B. in Tests oder auf nicht unterstützten Plattformen
    }
  }

  /// Fragt einmalig nach der Erlaubnis für Mitteilungen (beim ersten Einstempeln).
  static Future<void> erlaubnisAnfragen() async {
    if (!_bereit) return;
    try {
      await _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()?.requestNotificationsPermission();
      await _plugin.resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>()?.requestPermissions(alert: true, sound: true);
    } catch (_) {}
  }

  /// Plant „Noch eingestempelt?“ oder löscht die Erinnerung, je nach Status.
  static Future<void> ausstempelnPlanen({
    required String status,
    required Map<String, dynamic>? serverStatus,
    required List<OfflineBuchung> wartend,
  }) async {
    if (!_bereit) return;
    try {
      final puffer = (serverStatus?['erinnerung_minuten'] as num?)?.toInt() ?? 60;
      final jetzt = DateTime.now();
      final beginn = beginnHeute(serverStatus, wartend, jetzt);
      if (status == 'aus' || puffer <= 0 || beginn == null) {
        await _plugin.cancel(id: _idAusstempeln);
        return;
      }
      final soll = ((serverStatus?['heute']?['soll'] as num?) ?? 0).toInt();
      final wann = erinnerungsZeit(beginn, soll, puffer);
      if (!wann.isAfter(jetzt)) return; // Zeitpunkt schon vorbei: nicht erneut erinnern
      await _plugin.zonedSchedule(
        id: _idAusstempeln,
        scheduledDate: tz.TZDateTime.from(wann.toUtc(), tz.UTC),
        notificationDetails: _details,
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
        title: 'Noch eingestempelt?',
        body: 'Du bist seit ${beginn.hour.toString().padLeft(2, '0')}:${beginn.minute.toString().padLeft(2, '0')} Uhr eingestempelt. Ausstempeln nicht vergessen.',
      );
    } catch (_) {}
  }

  /// Vergleicht den Status der eigenen Anträge mit dem letzten Stand und meldet Entscheidungen.
  /// Gibt die Texte der neuen Entscheidungen zurück (für einen Hinweis in der App).
  static Future<List<String>> antraegePruefen(SharedPreferences prefs, List<dynamic> abwesenheiten, List<dynamic> korrekturen) async {
    final alt = Map<String, dynamic>.from(jsonDecode(prefs.getString(_kAntraege) ?? '{}') as Map);
    final neu = <String, String>{};
    final meldungen = <String>[];
    void pruefe(String art, Map<String, dynamic> a, String text) {
      final id = '$art:${a['id']}';
      final status = (a['status'] as String?) ?? '';
      neu[id] = status;
      if (alt[id] == 'beantragt' && (status == 'genehmigt' || status == 'abgelehnt')) {
        meldungen.add('$text wurde ${status == 'genehmigt' ? 'genehmigt' : 'abgelehnt'}.');
      }
    }

    for (final a in abwesenheiten.cast<Map<String, dynamic>>()) {
      final von = ((a['von'] as String?) ?? '').split(' ').first;
      final art = a['art'] == 'urlaub' ? 'Urlaubsantrag' : 'Antrag';
      pruefe('abw', a, '$art ab ${_datumDE(von)}');
    }
    for (final k in korrekturen.cast<Map<String, dynamic>>()) {
      final datum = ((k['datum'] as String?) ?? '').split(' ').first;
      pruefe('korr', k, 'Korrekturantrag vom ${_datumDE(datum)}');
    }
    await prefs.setString(_kAntraege, jsonEncode(neu));
    if (_bereit) {
      for (var i = 0; i < meldungen.length; i++) {
        try {
          await _plugin.show(id: 100 + i, title: 'Antrag beantwortet', body: meldungen[i], notificationDetails: _details);
        } catch (_) {}
      }
    }
    return meldungen;
  }

  static String _datumDE(String iso) {
    final t = iso.split('-');
    return t.length == 3 ? '${t[2]}.${t[1]}.' : iso;
  }
}
