import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createTestJwtPrivateJwk(): string {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" }) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  const thumbInput = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  jwk.kid = createHash("sha256").update(thumbInput).digest("base64url");
  jwk.alg = "ES256";
  jwk.use = "sig";
  return JSON.stringify(jwk);
}

export default defineConfig(async () => {
  const migrationsPath = path.join(__dirname, "migrations");
  const migrations = await readD1Migrations(migrationsPath);

  return {
    define: {
      "import.meta.env.DEV": "false",
      "import.meta.env.VITE_SHOW_DEV": "\"false\"",
    },
    plugins: [
      cloudflareTest({
        wrangler: {
          configPath: "./test/wrangler.test.jsonc",
        },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            JWT_PRIVATE_JWK: createTestJwtPrivateJwk(),
            TOTP_ENC_KEY: randomBytes(32).toString("base64url"),
            TURNSTILE_SECRET: "test-turnstile-secret",
          },
        },
      }),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      testTimeout: 30000,
    },
  };
});
