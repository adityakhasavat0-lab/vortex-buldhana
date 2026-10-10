import 'package:flutter_test/flutter_test.dart';
import 'package:ugc_movie_app/core/utils/count_formatter.dart';

void main() {
  group('formatCount', () {
    test('keeps counts below one thousand exact', () {
      expect(formatCount(0), '0');
      expect(formatCount(999), '999');
    });

    test('formats thousands with a lowercase k and up to one decimal', () {
      expect(formatCount(1000), '1k');
      expect(formatCount(10000), '10k');
      expect(formatCount(15500), '15.5k');
      expect(formatCount(999999), '999.9k');
    });

    test('formats millions with an uppercase M and up to one decimal', () {
      expect(formatCount(1000000), '1M');
      expect(formatCount(10500000), '10.5M');
    });
  });
}
