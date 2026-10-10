import 'package:flutter_test/flutter_test.dart';
import 'package:ugc_movie_app/features/movies/domain/movie_entity.dart';

void main() {
  group('MovieEntity', () {
    test('round trips backend JSON fields', () {
      final movie = MovieEntity.fromJson({
        'id': 'movie-01',
        'title': 'Vortex',
        'videoUrl': 'https://example.com/video.mp4',
        'thumbnailUrl': 'https://example.com/thumbnail.jpg',
        'creatorId': 'creator-01',
        'creatorName': 'Ari',
        'creatorHandle': '@ari',
        'caption': 'A short film',
        'likeCount': 12,
        'commentCount': 3,
      });

      expect(MovieEntity.fromJson(movie.toJson()).toJson(), movie.toJson());
    });

    test('uses safe defaults for absent or unexpected fields', () {
      final movie = MovieEntity.fromJson({
        'id': 10,
        'likeCount': 'many',
      });

      expect(movie.id, isEmpty);
      expect(movie.likeCount, 0);
      expect(movie.commentCount, 0);
    });
  });
}
