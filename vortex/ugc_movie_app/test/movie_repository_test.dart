import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ugc_movie_app/features/movies/data/movie_repository.dart';

void main() {
  group('HttpMovieRepository', () {
    test('loads shared V-Movies and resolves server-relative media URLs',
        () async {
      final client = MockClient((request) async {
        expect(request.url,
            Uri.parse('http://vortex.local:8000/api/shared-movies'));
        return http.Response(
          jsonEncode({
            'movies': [
              {
                'id': 'movie-123',
                'title': 'Night drive',
                'src': '/media/uploads/abc123.mp4',
                'uploader': 'creator_1',
                'likes': ['viewer-1', 'viewer-2'],
                'comments': ['comment-1'],
              },
            ],
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      });
      final repository = HttpMovieRepository(
        baseUri: Uri.parse('http://vortex.local:8000'),
        client: client,
      );

      final movies = await repository.fetchMovies();

      expect(movies, hasLength(1));
      expect(movies.single.id, 'movie-123');
      expect(movies.single.title, 'Night drive');
      expect(
        movies.single.videoUrl,
        'http://vortex.local:8000/media/uploads/abc123.mp4',
      );
      expect(movies.single.creatorId, 'creator_1');
      expect(movies.single.creatorHandle, '@creator_1');
      expect(movies.single.likeCount, 2);
      expect(movies.single.commentCount, 1);
      client.close();
    });

    test('surfaces private-network and server errors', () async {
      final client = MockClient(
        (_) async => http.Response(
          jsonEncode({'error': 'V-Movies are private-network only.'}),
          403,
        ),
      );
      final repository = HttpMovieRepository(
        baseUri: Uri.parse('http://vortex.local:8000'),
        client: client,
      );

      await expectLater(
        repository.fetchMovies(),
        throwsA(
          isA<MovieRepositoryException>().having(
            (error) => error.message,
            'message',
            'V-Movies are private-network only.',
          ),
        ),
      );
      client.close();
    });

    test('rejects media URLs outside the configured server origin', () async {
      final client = MockClient(
        (_) async => http.Response(
          jsonEncode({
            'movies': [
              {
                'id': 'movie-123',
                'title': 'Night drive',
                'src': 'https://untrusted.example/video.mp4',
                'uploader': 'creator_1',
              },
            ],
          }),
          200,
        ),
      );
      final repository = HttpMovieRepository(
        baseUri: Uri.parse('https://vortex.example'),
        client: client,
      );

      await expectLater(
        repository.fetchMovies(),
        throwsA(isA<FormatException>()),
      );
      client.close();
    });

    test('rejects a response without the expected movies list', () async {
      final client = MockClient(
        (_) async => http.Response(jsonEncode({'items': []}), 200),
      );
      final repository = HttpMovieRepository(
        baseUri: Uri.parse('https://vortex.example'),
        client: client,
      );

      await expectLater(
        repository.fetchMovies(),
        throwsA(isA<FormatException>()),
      );
      client.close();
    });

    test('requires an HTTP or HTTPS server origin', () {
      expect(
        () => HttpMovieRepository(
          baseUri: Uri.parse('file:///movies.json'),
          client: MockClient((_) async => http.Response('', 200)),
        ),
        throwsArgumentError,
      );
    });
  });
}
