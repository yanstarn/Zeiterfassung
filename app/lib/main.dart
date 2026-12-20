import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:intl/date_symbol_data_local.dart';
import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'erinnerung.dart';
import 'nfc.dart';
import 'screens/abwesenheiten_screen.dart';
import 'screens/anmelden_screen.dart';
import 'screens/konto_screen.dart';
import 'screens/profil_screen.dart';
import 'screens/stempeln_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('de_DE');
  final api = await Api.laden();
  await Erinnerungen.init();
  runApp(ZeiterfassungApp(api: api));
}

// Farben aus dem Praxislogo
const praxisBlau = Color(0xFF0097B6);
const praxisGruen = Color(0xFF69AA4D);

class ZeiterfassungApp extends StatelessWidget {
  const ZeiterfassungApp({super.key, required this.api});

  final Api api;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Zeiterfassung',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: praxisBlau),
        useMaterial3: true,
      ),
      darkTheme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: praxisBlau, brightness: Brightness.dark),
        useMaterial3: true,
      ),
      locale: const Locale('de', 'DE'),
      supportedLocales: const [Locale('de', 'DE')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Start(api: api),
    );
  }
}

/// Entscheidet zwischen Anmeldung und Hauptansicht und verarbeitet NFC-Links.
class Start extends StatefulWidget {
  const Start({super.key, required this.api});

  final Api api;

  @override
  State<Start> createState() => _StartState();
}

class _StartState extends State<Start> with WidgetsBindingObserver {
  final _appLinks = AppLinks();
  StreamSubscription<Uri>? _linkSub;
  final _stempelnKey = GlobalKey<StempelnScreenState>();
  int _tab = 0;
  String? _letzterLink;
  DateTime _letzterLinkZeit = DateTime(2000);
  String? _wartenderTag;

  Api get api => widget.api;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _linkSub = _appLinks.uriLinkStream.listen(_linkErhalten);
    _appLinks.getInitialLink().then((uri) {
      if (uri != null) _linkErhalten(uri);
    });
    api.erneuern().catchError((_) {}).whenComplete(() {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _linkSub?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _stempelnKey.currentState?.laden();
  }

  /// Ein NFC-Tag (Android) oder iPhone-Kurzbefehl öffnet zeiterfassung://stempeln?tag=…
  void _linkErhalten(Uri uri) {
    final code = tagCodeAusText(uri.toString());
    if (code == null) return;
    // Derselbe Link kann über getInitialLink und den Stream doppelt kommen
    final jetzt = DateTime.now();
    if (_letzterLink == uri.toString() && jetzt.difference(_letzterLinkZeit).inSeconds < 5) return;
    _letzterLink = uri.toString();
    _letzterLinkZeit = jetzt;
    if (!api.angemeldet) {
      _wartenderTag = code;
      return;
    }
    setState(() => _tab = 0);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _stempelnKey.currentState?.mitTagStempeln(code);
    });
  }

  void _angemeldet() {
    setState(() {});
    final tag = _wartenderTag;
    _wartenderTag = null;
    if (tag != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _stempelnKey.currentState?.mitTagStempeln(tag));
    }
  }

  void _abgemeldet() => setState(() => _tab = 0);

  @override
  Widget build(BuildContext context) {
    if (!api.angemeldet) return AnmeldenScreen(api: api, onAngemeldet: _angemeldet);
    final seiten = [
      StempelnScreen(key: _stempelnKey, api: api, onAbgemeldet: _abgemeldet),
      KontoScreen(api: api, onAbgemeldet: _abgemeldet),
      AbwesenheitenScreen(api: api, onAbgemeldet: _abgemeldet),
      ProfilScreen(api: api, onAbgemeldet: _abgemeldet),
    ];
    return Scaffold(
      body: IndexedStack(index: _tab, children: seiten),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.touch_app_outlined), selectedIcon: Icon(Icons.touch_app), label: 'Stempeln'),
          NavigationDestination(icon: Icon(Icons.schedule_outlined), selectedIcon: Icon(Icons.schedule), label: 'Stunden'),
          NavigationDestination(icon: Icon(Icons.beach_access_outlined), selectedIcon: Icon(Icons.beach_access), label: 'Abwesend'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profil'),
        ],
      ),
    );
  }
}
