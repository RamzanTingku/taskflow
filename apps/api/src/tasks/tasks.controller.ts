import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  createCommentSchema,
  createTaskSchema,
  moveTaskSchema,
  updateTaskSchema,
  type CreateTaskInput,
  type MoveTaskInput,
  type UpdateTaskInput,
} from "@taskflow/shared";
import { CurrentUser, type AuthUser } from "../common/auth.guard";
import { ZodPipe } from "../common/zod.pipe";
import { TasksService } from "./tasks.service";

@ApiTags("tickets")
@ApiBearerAuth()
@Controller()
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Post("projects/:projectId/tasks")
  create(@CurrentUser() u: AuthUser, @Param("projectId") projectId: string, @Body(new ZodPipe(createTaskSchema)) b: CreateTaskInput) {
    return this.tasks.create(u.id, projectId, b);
  }

  /** Ticket with comments and attachments (signed URLs). */
  @Get("tasks/:id")
  detail(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.tasks.detail(u.id, id);
  }

  @Patch("tasks/:id")
  update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body(new ZodPipe(updateTaskSchema)) b: UpdateTaskInput) {
    return this.tasks.update(u.id, id, b);
  }

  @Post("tasks/:id/move")
  @HttpCode(200)
  move(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body(new ZodPipe(moveTaskSchema)) b: MoveTaskInput) {
    return this.tasks.move(u.id, id, b);
  }

  @Delete("tasks/:id")
  @HttpCode(204)
  remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.tasks.remove(u.id, id);
  }

  @Post("tasks/:id/comments")
  comment(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body(new ZodPipe(createCommentSchema)) b: { body: string }) {
    return this.tasks.comment(u.id, id, b.body);
  }
}
