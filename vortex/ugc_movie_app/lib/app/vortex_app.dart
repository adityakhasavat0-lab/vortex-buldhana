import 'package:flutter/material.dart';

import '../features/messaging/data/message_repository.dart';
import '../features/movies/data/movie_repository.dart';
import '../features/movies/presentation/movie_feed_screen.dart';
import '../features/profile/data/follow_repository.dart';
import '../features/profile/data/profile_repository.dart';

class VortexApp extends StatelessWidget {
  const VortexApp({super.key});

  @override
  Widget build(BuildContext context) {
    final messageRepository = DemoMessageRepository();
    final movieRepository = DemoMovieRepository();
    final followRepository = SharedPreferencesFollowRepository();
    final profileRepository = DemoUserProfileRepository();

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
        movieRepository: movieRepository,
        messageRepository: messageRepository,
        followRepository: followRepository,
        profileRepository: profileRepository,
      ),
    );
  }
}
