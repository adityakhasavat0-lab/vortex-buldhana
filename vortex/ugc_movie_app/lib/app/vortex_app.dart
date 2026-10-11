import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../features/messaging/data/message_repository.dart';
import '../features/movies/data/movie_repository.dart';
import '../features/movies/presentation/movie_feed_screen.dart';
import '../features/profile/data/follow_repository.dart';
import '../features/profile/data/profile_repository.dart';

const _apiBaseUrl = String.fromEnvironment('VORTEX_API_BASE_URL');

class VortexApp extends StatefulWidget {
  const VortexApp({super.key});

  @override
  State<VortexApp> createState() => _VortexAppState();
}

class _VortexAppState extends State<VortexApp> {
  late final MessageRepository _messageRepository;
  late final MovieRepository _movieRepository;
  late final FollowRepository _followRepository;
  late final UserProfileRepository _profileRepository;
  http.Client? _httpClient;

  @override
  void initState() {
    super.initState();
    _messageRepository = DemoMessageRepository();
    _followRepository = SharedPreferencesFollowRepository();
    _profileRepository = DemoUserProfileRepository();

    if (_apiBaseUrl.trim().isEmpty) {
      _movieRepository = DemoMovieRepository();
      return;
    }
    final baseUri = Uri.tryParse(_apiBaseUrl.trim());
    if (baseUri == null) {
      throw ArgumentError.value(
        _apiBaseUrl,
        'VORTEX_API_BASE_URL',
        'Must be a valid HTTP(S) server URL.',
      );
    }
    final client = http.Client();
    _httpClient = client;
    _movieRepository = HttpMovieRepository(
      baseUri: baseUri,
      client: client,
    );
  }

  @override
  void dispose() {
    _httpClient?.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Vortex',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        brightness: Brightness.dark,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF8B5CF6),
          brightness: Brightness.dark,
        ),
        scaffoldBackgroundColor: const Color(0xFF09090D),
        useMaterial3: true,
      ),
      home: MovieFeedScreen(
        movieRepository: _movieRepository,
        messageRepository: _messageRepository,
        followRepository: _followRepository,
        profileRepository: _profileRepository,
      ),
    );
  }
}
