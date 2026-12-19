/// Anzeige-Helfer (deutsch).
library;

String _pad(int n) => n.toString().padLeft(2, '0');

/// Minuten als "7:30", mit Vorzeichen "+0:15" / "−1:05".
String stunden(num? minuten, {bool vorzeichen = false}) {
  final m = (minuten ?? 0).round();
  final vz = m < 0 ? '−' : (vorzeichen && m > 0 ? '+' : '');
  final a = m.abs();
  return '$vz${a ~/ 60}:${_pad(a % 60)}';
}

/// "2027-01-04" -> "04.01.2027"
String datumDE(String? iso) {
  if (iso == null || iso.length < 10) return '';
  final p = iso.substring(0, 10).split('-');
  return '${p[2]}.${p[1]}.${p[0]}';
}

/// "2027-01-04" -> "04.01."
String datumKurz(String? iso) {
  if (iso == null || iso.length < 10) return '';
  final p = iso.substring(0, 10).split('-');
  return '${p[2]}.${p[1]}.';
}

String isoDatum(DateTime d) => '${d.year}-${_pad(d.month)}-${_pad(d.day)}';

String isoMonat(DateTime d) => '${d.year}-${_pad(d.month)}';

const monatsnamen = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', //
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];

String monatName(String monat) {
  final p = monat.split('-');
  return '${monatsnamen[int.parse(p[1]) - 1]} ${p[0]}';
}

/// 2.5 -> "2,5", 3.0 -> "3"
String tage(num? t) {
  final v = (t ?? 0).toDouble();
  if (v == v.roundToDouble()) return v.toInt().toString();
  return v.toStringAsFixed(1).replaceAll('.', ',');
}

const abwesenheitsarten = {
  'urlaub': 'Urlaub',
  'krank': 'Krank',
  'kind_krank': 'Kind krank',
  'freizeitausgleich': 'Freizeitausgleich',
  'sonstiges': 'Sonstiges',
  'unbezahlt': 'Unbezahlt',
  'abwesend': 'Abwesend',
};

const statusTexte = {
  'beantragt': 'beantragt',
  'genehmigt': 'genehmigt',
  'abgelehnt': 'abgelehnt',
};

const hinweisTexte = {
  'doppelt_kommen': 'Doppeltes Kommen',
  'gehen_ohne_kommen': 'Gehen ohne Kommen',
  'ausstempeln_vergessen': 'Ausstempeln vergessen',
  'pause_abgezogen': 'Pause abgezogen',
  'ueber_10_stunden': 'Über 10 Stunden',
  'ruhezeit_unter_11_stunden': 'Ruhezeit unter 11 h',
  'arbeit_an_freiem_tag': 'Arbeit an freiem Tag',
};

const buchungsTypen = {
  'kommen': 'Kommen',
  'gehen': 'Gehen',
  'pause_start': 'Pause Start',
  'pause_ende': 'Pause Ende',
};
