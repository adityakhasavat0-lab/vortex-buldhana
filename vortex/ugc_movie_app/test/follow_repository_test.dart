import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:ugc_movie_app/features/profile/data/follow_repository.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late SharedPreferencesFollowRepository repository;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    repository = SharedPreferencesFollowRepository();
  });

  test('starts with no followed creators', () async {
    expect(await repository.fetchFollowedCreatorIds(), isEmpty);
  });

  test('saves follows and removes them when unfollowed', () async {
    await repository.setFollowing('creator-002', true);
    await repository.setFollowing('creator-001', true);

    expect(
      await SharedPreferencesFollowRepository().fetchFollowedCreatorIds(),
      {'creator-001', 'creator-002'},
    );

    await repository.setFollowing('creator-002', false);
    expect(
      await SharedPreferencesFollowRepository().fetchFollowedCreatorIds(),
      {'creator-001'},
    );
  });

  test('rejects an empty creator id', () async {
    await expectLater(
      repository.setFollowing('  ', true),
      throwsArgumentError,
    );
  });
}
