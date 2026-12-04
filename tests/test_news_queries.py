import os
import unittest
from datetime import datetime
import json
from types import SimpleNamespace
from unittest.mock import MagicMock, Mock, patch

from bs4 import BeautifulSoup

os.environ.setdefault("GROQ_API_KEY", "test-key")
os.environ.setdefault("FLASK_SECRET_KEY", "test-secret")

from app import (
    app,
    _classify_news_article,
    _commons_image_query,
    _entry_image_url,
    _extract_news_keywords,
    _fetch_news_article_image,
    _format_news_context,
    _image_url_from_article_page,
    _search_commons_news_image,
    get_flora_response,
    _split_article_paragraphs,
    sync_all_education_news,
    search_recent_news,
)


class FakeNewsCursor:
    def __init__(self, articles):
        self.articles = articles
        self.query = None
        self.parameters = None

    def __enter__(self):
        return self

    def __exit__(self, exception_type, exception, traceback):
        self.close()

    def execute(self, query, parameters=None):
        self.query = query
        self.parameters = parameters

    def fetchall(self):
        return self.articles

    def close(self):
        pass


class FakeNewsConnection:
    def __init__(self, articles):
        self.news_cursor = FakeNewsCursor(articles)

    def cursor(self):
        return self.news_cursor

    def close(self):
        pass


class FakeArticleCursor:
    def __init__(self, article):
        self.article = article
        self.queries = []

    def __enter__(self):
        return self

    def __exit__(self, exception_type, exception, traceback):
        return False

    def execute(self, query, parameters):
        self.queries.append((query, parameters))

    def fetchone(self):
        return self.article


class FakeArticleConnection:
    def __init__(self, article):
        self.article_cursor = FakeArticleCursor(article)
        self.committed = False

    def cursor(self):
        return self.article_cursor

    def commit(self):
        self.committed = True

    def close(self):
        pass


class FakeCounselorCursor:
    def __init__(self):
        self.description = []

    def execute(self, query, parameters=None):
        if "FROM streams" in query:
            self.description = [
                (name,)
                for name in (
                    "stream_name",
                    "matric_group",
                    "subjects",
                    "degree_pathways",
                    "career_scope",
                )
            ]
        elif "FROM colleges" in query:
            self.description = [
                (name,)
                for name in (
                    "name",
                    "city",
                    "province",
                    "sector",
                    "description",
                    "website_url",
                )
            ]

    def fetchall(self):
        return []

    def close(self):
        pass


class FakeCounselorConnection:
    def cursor(self):
        return FakeCounselorCursor()

    def close(self):
        pass


class ExtractNewsKeywordsTests(unittest.TestCase):
    def test_about_page_is_public_and_shows_flora_and_platform_features(self):
        app.config["TESTING"] = True
        client = app.test_client()

        response = client.get("/about")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Meet Flora:", response.data)
        self.assertIn(b'src="/static/flora.png"', response.data)
        self.assertIn(b'<video class="about-video-media"', response.data)
        self.assertIn(b'fiora%20ai%20vedio%20about.mp4', response.data)
        self.assertIn(b'class="about-video-layout"', response.data)
        self.assertIn(b'dashboard-campus.jpg', response.data)
        self.assertIn(b'controls muted', response.data)
        self.assertIn(b'IntersectionObserver', response.data)
        self.assertIn(b"AI-powered guidance", response.data)
        self.assertIn(b"Real-time news &amp; scholarships", response.data)
        self.assertIn(b"Muhammad Faseeh", response.data)
        self.assertIn(b"href=\"/about\"", client.get("/").data)

    def test_news_covers_use_real_photos_and_source_image_metadata(self):
        self.assertEqual(
            _entry_image_url(
                {
                    "link": "https://news.google.com/rss/articles/story",
                    "content": [
                        {
                            "value": (
                                '<div><img src="https://publisher.example/photo.jpg">'
                                "</div>"
                            )
                        }
                    ],
                }
            ),
            "https://publisher.example/photo.jpg",
        )
        self.assertEqual(
            _image_url_from_article_page(
                BeautifulSoup(
                    '<meta property="og:image" content="/images/story.webp">',
                    "html.parser",
                ),
                "https://news.google.com/rss/articles/story",
            ),
            "https://news.google.com/images/story.webp",
        )
        self.assertEqual(
            _image_url_from_article_page(
                BeautifulSoup(
                    '<meta property="og:image" '
                    'content="https://lh3.googleusercontent.com/photo=s0-w300-rw">',
                    "html.parser",
                ),
                "https://news.google.com/rss/articles/story",
            ),
            "https://lh3.googleusercontent.com/photo=s0-w1200",
        )

    def test_commons_image_query_uses_story_terms_when_title_is_generic(self):
        query = _commons_image_query(
            "Scholarships open",
            "Scholarships",
            "HEC awards grants for Balochistan students.",
        )

        self.assertIn("balochistan", query)
        self.assertIn("scholarship", query)
        self.assertIn("students", query)

    def test_news_sync_searches_commons_only_when_story_photo_is_missing(self):
        articles = [
            {
                "title": "Punjab intermediate admissions open",
                "description": "Punjab colleges have opened intermediate admissions.",
                "url": "https://www.dawn.com/news/admissions",
                "source": "Dawn",
                "image_url": "https://images.example.com/admissions.jpg",
            },
            {
                "title": "Punjab announces scholarships for matric students",
                "description": "Eligible Punjab students can apply for financial support.",
                "url": "https://www.dawn.com/news/scholarships",
                "source": "Dawn",
                "image_url": None,
            },
        ]
        connection = MagicMock()

        with (
            patch("app._scrape_ilmkidunya_articles", return_value=([], [])),
            patch(
                "app._fetch_education_rss_articles",
                return_value=(articles, [], len(articles), 1),
            ),
            patch("app._fetch_news_article_image", return_value=None),
            patch("app._has_cached_news_article_image", return_value=False),
            patch("app._has_cached_commons_image", return_value=False),
            patch("app._search_commons_news_image", return_value=None) as search,
            patch("app.init_news_db"),
            patch("app.get_news_db_connection", return_value=connection),
        ):
            sync_all_education_news()

        search.assert_called_once_with(
            articles[1]["title"],
            "Scholarships",
            articles[1]["description"],
        )

    def test_news_cards_show_a_designed_placeholder_when_no_photo_exists(self):
        article = {
            "id": 45,
            "title": "Punjab announces scholarships for matric students",
            "description": "Eligible Punjab students can apply for financial support.",
            "url": "https://www.dawn.com/news/scholarships",
            "category": "Scholarships",
            "source": "Dawn",
            "image_url": None,
            "commons_image_url": None,
            "published_date": datetime(2026, 12, 3),
            "created_at": datetime(2026, 12, 3),
        }
        connection = FakeNewsConnection([article])
        app.config["TESTING"] = True
        client = app.test_client()

        with client.session_transaction() as session:
            session["user_id"] = 1
            session["user_name"] = "Test Student"
        with patch("app.get_news_db_connection", return_value=connection):
            response = client.get("/news")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b'class="news-cover-placeholder"', response.data)
        self.assertIn(b"Story photo unavailable", response.data)
        self.assertIn(b"Preview story", response.data)

    def test_google_news_article_cover_uses_google_hosted_story_image(self):
        html_content = (
            '<meta property="og:image" '
            'content="https://lh3.googleusercontent.com/news-photo.jpg">'
        ).encode("utf-8")
        response = Mock(
            url="https://news.google.com/rss/articles/story-with-image",
            content=html_content,
            headers={"Content-Type": "text/html; charset=utf-8"},
        )
        response.raise_for_status.return_value = None

        with patch("app.requests.get", return_value=response) as get:
            image_url = _fetch_news_article_image(
                "https://news.google.com/rss/articles/story-with-image"
            )

        self.assertEqual(
            image_url,
            "https://lh3.googleusercontent.com/news-photo.jpg",
        )
        get.assert_called_once()

    def test_article_route_prefers_original_news_photo_over_commons_photo(self):
        article = {
            "id": 44,
            "title": "Punjab intermediate admissions open",
            "description": "A brief update on Punjab intermediate admissions.",
            "url": "https://example.com/story",
            "category": "Education",
            "source": "Example News",
            "image_url": "https://images.example.com/story-photo.jpg",
            "commons_image_url": (
                "https://upload.wikimedia.org/wikipedia/commons/thumb/"
                "student-photo.jpg"
            ),
            "commons_image_credit": "Student Photographer",
            "commons_image_license": "CC BY-SA 4.0",
            "commons_image_page_url": (
                "https://commons.wikimedia.org/wiki/File:Student_photo.jpg"
            ),
            "published_date": datetime(2026, 12, 3),
            "created_at": datetime(2026, 12, 3),
        }
        connection = FakeArticleConnection(article)
        app.config["TESTING"] = True
        client = app.test_client()

        with client.session_transaction() as session:
            session["user_id"] = 1
            session["user_name"] = "Test Student"
        with patch("app.get_news_db_connection", return_value=connection):
            response = client.get("/news/read/44")

        self.assertEqual(response.status_code, 200)
        self.assertIn(
            b'src="https://images.example.com/story-photo.jpg"',
            response.data,
        )
        self.assertIn(b"Story photo", response.data)
        self.assertNotIn(b"upload.wikimedia.org", response.data)

    def test_commons_image_search_uses_free_license_and_returns_attribution(self):
        response = Mock(
            content=b"{}",
            json=Mock(
                return_value={
                    "query": {
                        "pages": [
                            {
                                "imageinfo": [
                                    {
                                        "mime": "image/jpeg",
                                        "width": 1600,
                                        "height": 900,
                                        "thumburl": (
                                            "https://upload.wikimedia.org/"
                                            "wikipedia/commons/thumb/free-photo.jpg"
                                        ),
                                        "descriptionurl": (
                                            "https://commons.wikimedia.org/wiki/"
                                            "File:Free_photo.jpg"
                                        ),
                                        "extmetadata": {
                                            "LicenseShortName": {
                                                "value": "CC BY-NC 4.0"
                                            },
                                            "Artist": {"value": "Non-free Artist"},
                                        },
                                    }
                                ]
                            },
                            {
                                "imageinfo": [
                                    {
                                        "mime": "image/jpeg",
                                        "width": 1600,
                                        "height": 900,
                                        "thumburl": (
                                            "https://upload.wikimedia.org/"
                                            "wikipedia/commons/thumb/commons-photo.jpg"
                                        ),
                                        "descriptionurl": (
                                            "https://commons.wikimedia.org/wiki/"
                                            "File:Commons_photo.jpg"
                                        ),
                                        "extmetadata": {
                                            "LicenseShortName": {
                                                "value": "CC BY-SA 4.0"
                                            },
                                            "LicenseUrl": {
                                                "value": (
                                                    "https://creativecommons.org/"
                                                    "licenses/by-sa/4.0/"
                                                )
                                            },
                                            "Artist": {
                                                "value": "<a>Sample Artist</a>"
                                            },
                                        },
                                    }
                                ]
                            },
                        ]
                    }
                }
            ),
        )
        response.raise_for_status.return_value = None

        with patch("app.requests.get", return_value=response) as get:
            image = _search_commons_news_image(
                "Pakistan college scholarships open", "Scholarships"
            )

        self.assertEqual(
            image,
            {
                "url": (
                    "https://upload.wikimedia.org/"
                    "wikipedia/commons/thumb/commons-photo.jpg"
                ),
                "credit": "Sample Artist",
                "license": "CC BY-SA 4.0",
                "license_url": "https://creativecommons.org/licenses/by-sa/4.0/",
                "page_url": (
                    "https://commons.wikimedia.org/wiki/File:Commons_photo.jpg"
                ),
            },
        )
        parameters = get.call_args.kwargs["params"]
        self.assertEqual(parameters["gsrnamespace"], 6)
        self.assertEqual(parameters["iiurlwidth"], 1200)
        self.assertEqual(
            parameters["gsrsearch"],
            _commons_image_query(
                "Pakistan college scholarships open", "Scholarships"
            ),
        )

    def test_long_article_description_is_split_into_paragraphs(self):
        paragraphs = _split_article_paragraphs(
            "First sentence. Second sentence. Third sentence. "
            "Fourth sentence. Fifth sentence. Sixth sentence. "
            "Seventh sentence."
        )

        self.assertEqual(len(paragraphs), 3)
        self.assertEqual(paragraphs[0], "First sentence. Second sentence. Third sentence.")
        self.assertEqual(paragraphs[-1], "Seventh sentence.")

    def test_generic_education_news_query_uses_recent_relevant_articles(self):
        self.assertEqual(_extract_news_keywords("latest education news"), [])
        self.assertEqual(
            _extract_news_keywords("latest educational news in Pakistan"),
            [],
        )

    def test_specific_news_topics_remain_searchable(self):
        self.assertEqual(
            _extract_news_keywords("latest scholarship news in Pakistan"),
            ["scholarship"],
        )
        self.assertEqual(
            _extract_news_keywords("latest ICS education news"),
            ["ics"],
        )

    def test_only_pakistan_post_matric_opportunities_are_classified(self):
        examples = (
            (
                "Punjab announces scholarships for matric students",
                "Eligible students in Punjab can apply for financial support.",
                "Dawn",
                "https://www.dawn.com/news/example",
                "Scholarships",
            ),
            (
                "Intermediate student internships open in Pakistan",
                "The program is open to college students.",
                "Example News",
                "https://example.pk/internships",
                "Internships",
            ),
            (
                "Pakistan diploma admissions open",
                "Applications are open for intermediate students.",
                "Example News",
                "https://example.pk/diploma",
                "Diplomas & Training",
            ),
        )
        for title, description, source, url, expected_category in examples:
            with self.subTest(title=title):
                self.assertEqual(
                    _classify_news_article(title, description, "", source, url),
                    expected_category,
                )

        child_marriage_article = (
            "Khyber Pakhtunkhwa advances child marriage legislation",
            "The provincial task force discussed inter-provincial coordination "
            "and the proposed law.",
        )
        self.assertIsNone(
            _classify_news_article(
                *child_marriage_article,
                source="Dawn",
                article_url="https://www.dawn.com/news/example",
            )
        )
        self.assertIsNone(
            _classify_news_article(
                "Intermediate admissions open in Bangladesh",
                "Students may apply for college.",
                source="Example News",
                article_url="https://example.com/admissions",
            )
        )

    def test_generic_education_news_query_returns_recent_post_matric_headline(self):
        article = {
            "title": "Intermediate college admissions open",
            "description": "Students in Punjab can apply for intermediate college admissions.",
            "url": "https://example.com/admissions",
            "source": "Education News",
            "published_date": None,
        }
        connection = FakeNewsConnection([article])

        with patch("app.get_news_db_connection", return_value=connection):
            results = search_recent_news("latest education news")

        self.assertEqual(results, [article])
        self.assertNotIn("title LIKE", connection.news_cursor.query)
        self.assertNotIn("INTERVAL 7 DAY", connection.news_cursor.query)
        self.assertEqual(connection.news_cursor.parameters, [])

    def test_news_context_includes_story_and_verified_apply_links(self):
        context = json.loads(
            _format_news_context(
                [
                    {
                        "category": "Admissions",
                        "title": "Punjab intermediate admissions open",
                        "description": "Punjab colleges have opened intermediate admissions.",
                        "source": "Dawn",
                        "published_date": datetime(2026, 12, 3),
                        "url": "https://www.dawn.com/news/admissions",
                    },
                    {
                        "category": "Scholarships",
                        "title": "Punjab matric scholarships announced",
                        "description": "A scholarship program was announced.",
                        "source": "Dawn",
                        "published_date": None,
                        "url": "https://www.dawn.com/news/scholarships",
                    },
                ]
            )
        )

        self.assertEqual(len(context), 2)
        self.assertEqual(
            context[0]["verified_application_portal"],
            "https://ocas.punjab.gov.pk/",
        )
        self.assertEqual(context[0]["story_url"], "https://www.dawn.com/news/admissions")
        self.assertIsNone(context[1]["verified_application_portal"])

    def test_flora_uses_saved_news_context_for_details_and_application_guidance(self):
        article = {
            "category": "Admissions",
            "title": "Punjab intermediate admissions open",
            "description": "Punjab colleges have opened intermediate admissions.",
            "source": "Dawn",
            "published_date": datetime(2026, 12, 3),
            "url": "https://www.dawn.com/news/admissions",
        }
        completion = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content="News answer"))]
        )
        completion_create = Mock(return_value=completion)
        groq_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=completion_create)
            )
        )

        with (
            patch("app.search_recent_news", return_value=[article]),
            patch("app.get_db_connection", return_value=FakeCounselorConnection()),
            patch("app.groq_client", groq_client),
        ):
            response = get_flora_response(
                "Tell me more about Punjab intermediate admissions and where to apply",
                [],
            )

        self.assertEqual(response, "News answer")
        prompt = completion_create.call_args.kwargs["messages"][0]["content"]
        self.assertIn("Punjab colleges have opened intermediate admissions.", prompt)
        self.assertIn("https://www.dawn.com/news/admissions", prompt)
        self.assertIn("https://ocas.punjab.gov.pk/", prompt)

    def test_article_route_renders_saved_story_on_site(self):
        article = {
            "id": 42,
            "title": "Punjab intermediate admissions open",
            "description": "A brief update on Punjab intermediate admissions.",
            "url": "https://example.com/story",
            "category": "Education",
            "source": "Example News",
            "image_url": None,
            "commons_image_url": (
                "https://upload.wikimedia.org/wikipedia/commons/thumb/"
                "student-photo.jpg"
            ),
            "commons_image_credit": "Student Photographer",
            "commons_image_license": "CC BY-SA 4.0",
            "commons_image_license_url": (
                "https://creativecommons.org/licenses/by-sa/4.0/"
            ),
            "commons_image_page_url": (
                "https://commons.wikimedia.org/wiki/File:Student_photo.jpg"
            ),
            "published_date": datetime(2026, 12, 3),
            "created_at": datetime(2026, 12, 3),
        }
        connection = FakeArticleConnection(article)
        app.config["TESTING"] = True
        client = app.test_client()

        with client.session_transaction() as session:
            session["user_id"] = 1
            session["user_name"] = "Test Student"
        with patch("app.get_news_db_connection", return_value=connection):
            response = client.get("/news/read/42")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"A brief update on Punjab intermediate admissions.", response.data)
        self.assertIn(b'href="https://example.com/story"', response.data)
        self.assertIn(
            b'src="https://upload.wikimedia.org/wikipedia/commons/thumb/student-photo.jpg"',
            response.data,
        )
        self.assertIn(b"Student Photographer", response.data)
        self.assertIn(b"CC BY-SA 4.0", response.data)
        self.assertNotIn(b"Representative category photo", response.data)
        self.assertNotIn(b"data-fallback-src", response.data)
        self.assertNotIn(b"data:image/svg+xml", response.data)
        self.assertTrue(connection.committed)
        self.assertIn("INSERT INTO news_article_views", connection.article_cursor.queries[1][0])

    def test_article_route_hides_general_education_articles(self):
        article = {
            "id": 43,
            "title": "Khyber Pakhtunkhwa advances child marriage legislation",
            "description": "The task force discussed inter-provincial coordination.",
            "url": "https://www.dawn.com/news/example",
            "category": "Education",
            "source": "Dawn",
            "image_url": None,
            "published_date": datetime(2026, 12, 3),
            "created_at": datetime(2026, 12, 3),
        }
        connection = FakeArticleConnection(article)
        app.config["TESTING"] = True
        client = app.test_client()

        with client.session_transaction() as session:
            session["user_id"] = 1
            session["user_name"] = "Test Student"
        with patch("app.get_news_db_connection", return_value=connection):
            response = client.get("/news/read/43")

        self.assertEqual(response.status_code, 404)
        self.assertEqual(len(connection.article_cursor.queries), 1)


if __name__ == "__main__":
    unittest.main()
