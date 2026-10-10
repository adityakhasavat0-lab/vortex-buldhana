String formatCount(num count) {
  final value = count.toDouble();
  if (!value.isFinite) return '0';
  final absoluteValue = value.abs();

  if (absoluteValue >= 1000000) {
    return '${_trimDecimal(absoluteValue / 1000000)}M';
  }
  if (absoluteValue >= 1000) {
    final amount = _trimDecimal(absoluteValue / 1000);
    return '${amount == '1000' ? '999.9' : amount}k';
  }
  return count.toString();
}

String _trimDecimal(double value) {
  final rounded = (value * 10).round() / 10;
  return rounded.toStringAsFixed(1).replaceFirst(RegExp(r'\.0$'), '');
}
