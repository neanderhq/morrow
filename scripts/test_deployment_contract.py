"""Keep maintained recipe examples usable without model-generated metadata.

These focused checks catch example drift; the publisher's static validator is
authoritative. Run from any directory with PyYAML 6.0.3 installed.
"""
from pathlib import Path
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]

# The first Neander release that accepts each provisioned binding in the recipe (the two
# base bindings are older than the release listed). Neander's
# validator is not public, so these were read by running each release's own
# validate_compose_document on this recipe. Add a row when the recipe gains a binding.
BINDING_RELEASES = {
    ('Neon', 'DATABASE_URL', None): '2026.12.1796554755',
    ('Neander', 'BETTER_AUTH_URL', 'public_origin'): '2026.12.1796554755',
    ('IdentityPlatform', 'NEANDER_AUTH_FIRST_PUBLISHER_URL', None): '2026.12.1796992714',
    ('Neander', 'TRUSTED_CLIENT_IP_HEADER', 'client_ip_header'): '2026.12.1797191902',
    ('IdentityPlatform', 'NEANDER_AUTH_CREDENTIAL_MODE', None): '2026.12.1797358504',
}
# The first release whose Preview helper has the call the app's first setup makes.
PREVIEW_OWNER_CALL = 'requestPreviewOwner'
PREVIEW_OWNER_RELEASE = '2026.12.1797524831'


class DeploymentExamplesTests(unittest.TestCase):
    def test_installed_app_recipe_declares_database_and_email_auth(self):
        metadata = yaml.safe_load((ROOT / '.neander/compose.yaml').read_text())['x-neander']
        requirements = {item['name']: item for item in metadata['environment']}
        self.assertEqual(set(requirements), {
            'DATABASE_URL', 'BETTER_AUTH_URL', 'BETTER_AUTH_SECRET', 'NEANDER_AUTH_FIRST_PUBLISHER_URL',
            'TRUSTED_CLIENT_IP_HEADER',
            'NEANDER_AUTH_CREDENTIAL_MODE',
        })
        self.assertEqual(metadata['contract_version'], 2)
        self.assertEqual(metadata['managed_services'], {'web': ['auth', 'email']})
        self.assertFalse(any(row['source'] == 'user' for row in requirements.values()))
        self.assertEqual(metadata['migration'], 'nextjs-drizzle')
        self.assertEqual(metadata['ingress']['root_probe'], '/api/health')
        self.assertEqual(requirements['DATABASE_URL']['provider'], 'Neon')
        self.assertEqual(requirements['BETTER_AUTH_URL']['provider'], 'Neander')
        self.assertEqual(requirements['BETTER_AUTH_URL']['binding'], 'public_origin')
        self.assertEqual(requirements['NEANDER_AUTH_FIRST_PUBLISHER_URL']['source'], 'provisioned')
        self.assertEqual(requirements['NEANDER_AUTH_FIRST_PUBLISHER_URL']['provider'], 'IdentityPlatform')
        self.assertEqual(requirements['NEANDER_AUTH_CREDENTIAL_MODE'], {
            'name': 'NEANDER_AUTH_CREDENTIAL_MODE',
            'service': 'web',
            'required': False,
            'source': 'provisioned',
            'provider': 'IdentityPlatform',
        })
        self.assertIsNone(requirements['BETTER_AUTH_SECRET']['provider'])
        self.assertEqual(requirements['BETTER_AUTH_SECRET']['generator'], 'opaque-random')
        # Neander fills this only where its load balancer sets the header; it must stay optional.
        self.assertEqual(requirements['TRUSTED_CLIENT_IP_HEADER'], {
            'service': 'web', 'name': 'TRUSTED_CLIENT_IP_HEADER', 'required': False,
            'source': 'provisioned', 'provider': 'Neander', 'binding': 'client_ip_header',
        })
        template = yaml.safe_load((ROOT / '.neander/template.yaml').read_text())
        self.assertEqual(template['seed']['command'], ['pnpm', 'run', 'db:seed', '--initial-publish'])

    def test_minimum_release_supports_the_bindings_and_preview_owner_call(self):
        environment = yaml.safe_load((ROOT / '.neander/compose.yaml').read_text())['x-neander']['environment']
        provisioned = {(item['provider'], item['name'], item.get('binding')) for item in environment if item['source'] == 'provisioned'}
        self.assertLessEqual(provisioned, set(BINDING_RELEASES), 'Record the first Neander release that accepts a new binding')
        self.assertIn(PREVIEW_OWNER_CALL, (ROOT / 'server/publisher.ts').read_text(), 'Update the Preview owner requirement if this call moves')
        needed = {BINDING_RELEASES[item] for item in provisioned} | {PREVIEW_OWNER_RELEASE}
        release = lambda value: tuple(int(part) for part in value.split('.'))
        minimum = yaml.safe_load((ROOT / '.neander/template.yaml').read_text())['minimum_neander_release']
        self.assertGreaterEqual(release(minimum), max(map(release, needed)))
        self.assertIn(minimum, (ROOT / 'docs/development.md').read_text())

    def test_database_and_auth_recipes_declare_complete_requirements(self):
        examples = list((ROOT / '.neander/blocks').glob('*/.neander/compose.yaml.example'))
        self.assertEqual(len(examples), 2)
        for path in examples:
            with self.subTest(block=path.parent.parent.name):
                recipe = yaml.safe_load(path.read_text())
                metadata = recipe['x-neander']
                self.assertIn(metadata['migration'], ('nextjs-drizzle', 'fastapi-alembic'))
                requirements = metadata['environment']
                names = [item['name'] for item in requirements]
                self.assertEqual(len(names), len(set(names)))
                self.assertIn('DATABASE_URL', names)
                for item in requirements:
                    self.assertTrue({'service', 'name', 'required', 'source', 'provider'} <= item.keys())
                    self.assertEqual(item['service'], 'web')
                    self.assertIs(item['required'], True)
                    if item['source'] == 'provisioned':
                        if item['name'] == 'DATABASE_URL':
                            self.assertEqual(item['provider'], 'Neon')
                        else:
                            self.assertEqual(item['provider'], 'Neander')
                            self.assertEqual(item['binding'], 'public_origin')
                    else:
                        self.assertIsNone(item['provider'])
                        self.assertIn(item['source'], ('user', 'generated'))
                        if item['source'] == 'generated':
                            self.assertEqual(item['generator'], 'opaque-random')
                if len(requirements) > 1:
                    self.assertEqual(len(requirements), 5)
                    self.assertEqual(metadata['ingress']['root_probe'], '/api/health')
                    self.assertIn('GOOGLE_CLIENT_ID', names)
                    self.assertIn('GOOGLE_CLIENT_SECRET', names)
                self.assertEqual(recipe['secrets'], {'neander_environment': {'file': '/run/neander/secrets/neander_environment'}})
                self.assertEqual(recipe['services']['web']['secrets'], ['neander_environment'])
                self.assertNotIn('environment', recipe['services']['web'])
                self.assertTrue((ROOT / recipe['services']['web']['build']['dockerfile']).is_file())

    def test_better_auth_uses_cli_schema_then_drizzle_migration(self):
        readme = (ROOT / '.neander/blocks/better-auth/README.md').read_text()
        self.assertIn('pnpm exec auth generate', readme)
        self.assertIn('--config .neander/auth-schema-config.ts', readme)
        self.assertIn('--output server/auth-schema.ts', readme)
        self.assertIn('pnpm exec drizzle-kit generate', readme)
        self.assertIn('Do not use `auth migrate`', readme)
        self.assertIn('node --env-file=.env.local .neander/migrate.mjs', readme)
        checker = (ROOT / '.neander/blocks/better-auth/.neander/check-auth.mjs.example').read_text()
        self.assertIn('runtime verification only', checker)


if __name__ == '__main__':
    unittest.main()
