import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:zeiterfassung/screens/stempel_knopf.dart';

void main() {
  Widget huelle(Widget kind) => MaterialApp(home: Scaffold(body: Center(child: kind)));

  testWidgets('Logo-Knopf stempelt beim Tippen und zeigt den Status', (tester) async {
    var getippt = 0;
    await tester.pumpWidget(huelle(StempelKnopf(status: 'aus', onTap: () => getippt++)));
    expect(find.text('Tippen zum Kommen'), findsOneWidget);
    await tester.tap(find.byType(InkWell));
    expect(getippt, 1);

    await tester.pumpWidget(huelle(StempelKnopf(status: 'da', onTap: () => getippt++)));
    expect(find.text('Tippen zum Gehen'), findsOneWidget);
  });

  testWidgets('Während des Stempelns ist der Knopf gesperrt', (tester) async {
    var getippt = 0;
    await tester.pumpWidget(huelle(StempelKnopf(status: 'da', laeuft: true, onTap: () => getippt++)));
    await tester.tap(find.byType(InkWell));
    expect(getippt, 0);
  });
}
