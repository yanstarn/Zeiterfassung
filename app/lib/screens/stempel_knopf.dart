import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

/// Großer runder Stempel-Knopf mit dem Praxislogo.
///
/// Der Ring zeigt den Status: grün = eingestempelt, orange = Pause, grau = nicht da.
/// Das Logo kommt vom Server (vom Admin hochgeladen), sonst aus assets/logo.png.
class StempelKnopf extends StatelessWidget {
  const StempelKnopf({
    super.key,
    required this.status,
    required this.onTap,
    this.logoUrl,
    this.laeuft = false,
    this.groesse = 210,
  });

  /// "aus" | "da" | "pause"
  final String status;
  final VoidCallback? onTap;
  final String? logoUrl;
  final bool laeuft;
  final double groesse;

  static const _platzhalter = AssetImage('assets/logo.png');

  String get beschriftung => switch (status) {
        'aus' => 'Tippen zum Kommen',
        'pause' => 'Tippen zum Gehen',
        _ => 'Tippen zum Gehen',
      };

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final ringFarbe = switch (status) {
      'da' => const Color(0xFF69AA4D), // Grün aus dem Praxislogo
      'pause' => Colors.orange.shade700,
      _ => t.colorScheme.outlineVariant,
    };
    final logo = (logoUrl != null && logoUrl!.isNotEmpty)
        ? Image.network(
            logoUrl!,
            fit: BoxFit.contain,
            errorBuilder: (_, _, _) => const Image(image: _platzhalter, fit: BoxFit.contain),
          )
        : const Image(image: _platzhalter, fit: BoxFit.contain);

    return Semantics(
      button: true,
      label: beschriftung,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: groesse,
            height: groesse,
            child: Stack(
              alignment: Alignment.center,
              children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 300),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: Colors.white,
                    border: Border.all(color: ringFarbe, width: 10),
                    boxShadow: [
                      BoxShadow(color: ringFarbe.withValues(alpha: 0.35), blurRadius: status == 'aus' ? 8 : 24, spreadRadius: 1),
                    ],
                  ),
                ),
                Material(
                  type: MaterialType.transparency,
                  shape: const CircleBorder(),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: (onTap == null || laeuft)
                        ? null
                        : () {
                            HapticFeedback.mediumImpact();
                            onTap!();
                          },
                    child: Padding(
                      padding: EdgeInsets.all(groesse * 0.14),
                      child: Opacity(opacity: laeuft ? 0.4 : 1, child: logo),
                    ),
                  ),
                ),
                if (laeuft) SizedBox(width: groesse - 6, height: groesse - 6, child: CircularProgressIndicator(strokeWidth: 4, color: ringFarbe)),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Text(beschriftung, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
