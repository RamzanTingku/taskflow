import { Body, Controller, Delete, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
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

@ApiTags("tasks")
@ApiBearerAuth()
@Controller()
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Post("boards/:boardId/tasks")
  create(
    @CurrentUser() user: AuthUser,
    @Param("boardId") boardId: string,
    @Body(new ZodPipe(createTaskSchema)) body: CreateTaskInput,
  ) {
    return this.tasks.create(user.id, boardId, body);
  }

  @Patch("tasks/:id")
  update(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(new ZodPipe(updateTaskSchema)) body: UpdateTaskInput) {
    return this.tasks.update(user.id, id, body);
  }

  @Post("tasks/:id/move")
  @HttpCode(200)
  move(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(new ZodPipe(moveTaskSchema)) body: MoveTaskInput) {
    return this.tasks.move(user.id, id, body);
  }

  @Delete("tasks/:id")
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.tasks.remove(user.id, id);
  }
}
