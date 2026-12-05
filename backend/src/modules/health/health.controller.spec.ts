import { Test, TestingModule } from "@nestjs/testing";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HealthController } from "./health.controller";
import { PrismaService } from "../../shared/database/prisma.service";
import { ConfigService } from "@nestjs/config";

describe("HealthController", () => {
  let controller: HealthController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: PrismaService,
          useValue: {
            $queryRaw: jest.fn().mockResolvedValue([{ "?column?": 1 }]),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest
              .fn()
              .mockReturnValue({ appVersion: "test", gitSha: "test" }),
          },
        },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  it("should return health status", () => {
    const result = controller.checkHealth();
    expect(result.status).toBe("healthy");
    expect(result.version).toBeDefined();
  });

  it("documents the health response returned by the controller", () => {
    const document = JSON.parse(
      readFileSync(join(process.cwd(), "spec/openapi.json"), "utf8"),
    );
    const schema =
      document.paths["/health"].get.responses["200"].content["application/json"]
        .schema;
    const result = controller.checkHealth();
    expect(schema.properties.status.enum).toContain(result.status);
    expect(schema.required).toEqual(
      expect.arrayContaining(["status", "uptime", "version"]),
    );
    expect(schema.properties.uptime.type).toBe("number");
    expect(schema.properties.version.type).toBe("string");
  });

  it("should return ready status", async () => {
    await expect(controller.checkReady()).resolves.toEqual({ status: "ready" });
  });
});
