import 'package:material_ui/material_ui.dart';

/// Kleine Kachel mit Titel, großem Wert und Unterzeile.
class Kennzahl extends StatelessWidget {
  const Kennzahl({super.key, required this.titel, required this.wert, this.unter, this.farbeNachWert});

  final String titel;
  final String wert;
  final String? unter;

  /// Wenn gesetzt: grün bei > 0, rot bei < 0.
  final num? farbeNachWert;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    Color? farbe;
    if (farbeNachWert != null && farbeNachWert! > 0) farbe = t.colorScheme.primary;
    if (farbeNachWert != null && farbeNachWert! < 0) farbe = t.colorScheme.error;
    return Card(
      elevation: 0,
      color: t.colorScheme.surfaceContainerLow,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(titel, style: t.textTheme.labelMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
            const SizedBox(height: 4),
            Text(wert, style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700, color: farbe)),
            if (unter != null) Text(unter!, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
          ],
        ),
      ),
    );
  }
}

class FehlerKarte extends StatelessWidget {
  const FehlerKarte({super.key, required this.text, this.onNochmal});

  final String text;
  final VoidCallback? onNochmal;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Card(
      color: t.colorScheme.errorContainer,
      elevation: 0,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(text, style: TextStyle(color: t.colorScheme.onErrorContainer)),
            if (onNochmal != null) TextButton(onPressed: onNochmal, child: const Text('Nochmal versuchen')),
          ],
        ),
      ),
    );
  }
}

class Pille extends StatelessWidget {
  const Pille(this.text, {super.key, this.farbe});

  final String text;
  final Color? farbe;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final f = farbe ?? t.colorScheme.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: f.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Text(text, style: t.textTheme.labelSmall?.copyWith(color: f, fontWeight: FontWeight.w600)),
    );
  }
}

/// Fragt einen Text ab (z.B. Kommentar). Liefert null bei Abbruch.
Future<String?> textAbfragen(BuildContext context, {required String titel, required String text, required String feld}) {
  final c = TextEditingController();
  return showDialog<String>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(titel),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(text),
          const SizedBox(height: 12),
          TextField(controller: c, autofocus: true, decoration: InputDecoration(labelText: feld, border: const OutlineInputBorder())),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Abbrechen')),
        FilledButton(onPressed: () => Navigator.pop(ctx, c.text.trim()), child: const Text('Stempeln')),
      ],
    ),
  );
}

Color statusFarbe(BuildContext context, String status) {
  final t = Theme.of(context);
  switch (status) {
    case 'genehmigt':
      return t.colorScheme.primary;
    case 'abgelehnt':
      return t.colorScheme.error;
    default:
      return Colors.orange.shade800;
  }
}
