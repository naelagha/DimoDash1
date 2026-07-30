import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import portfolioRouter from "./portfolio";
import settingsRouter from "./settings";
import importsRouter from "./imports";
import analyticsRouter from "./analytics";
import queueRouter from "./queue";
import qiRouter from "./qi";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(portfolioRouter);
router.use(settingsRouter);
router.use(importsRouter);
router.use(analyticsRouter);
router.use(queueRouter);
router.use(qiRouter);

export default router;
